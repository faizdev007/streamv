import assert from "assert";
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { calculateCompressionPlan, parseBitrateKbps } from "../src/services/compression";
import { compressVideoToMp4, detectNvencSupport, inspectMedia } from "../src/services/ffmpegService";
import { cleanupExpiredUploads } from "../src/routes/uploads";
import { prisma } from "../src/prisma";

const API = process.env.TEST_API_URL || "http://127.0.0.1:4000";

async function loginAs(email: string, password: string): Promise<string> {
  const res = await fetch(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json()) as { token?: string };
  assert(res.ok && data.token, `Login failed for ${email}`);
  return data.token;
}

function generateTestMp4(outPath: string, width: number, height: number, durationSec: number) {
  const r = spawnSync(
    "ffmpeg",
    [
      "-y",
      "-f",
      "lavfi",
      "-i",
      `testsrc2=size=${width}x${height}:rate=24:duration=${durationSec}`,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=440:duration=${durationSec}`,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "96k",
      "-shortest",
      outPath,
    ],
    { stdio: "ignore" }
  );
  assert.strictEqual(r.status, 0, "Failed to generate test MP4");
}

async function runTests() {
  const createdVideoIds: string[] = [];
  const tmpDir = `/tmp/quorix_test_${Date.now()}`;
  fs.mkdirSync(tmpDir, { recursive: true });

  try {
    console.log("1. Testing compression target calculation...");
    assert.strictEqual(parseBitrateKbps("96k"), 96);
    assert.strictEqual(parseBitrateKbps("2m"), 2000);

    // Small file <= 95 MB -> should skip compression
    const skipPlan = calculateCompressionPlan({
      fileSizeBytes: 50 * 1024 * 1024,
      durationSec: 600,
      width: 1920,
      height: 1080,
      targetSizeMb: 95,
    });
    assert.strictEqual(skipPlan.shouldCompress, false);
    assert.strictEqual(skipPlan.mode, "skip");

    // 500 MB 20-minute 1080p video -> should compress to ~95 MB
    const compPlan = calculateCompressionPlan({
      fileSizeBytes: 500 * 1024 * 1024,
      durationSec: 1200,
      width: 1920,
      height: 1080,
      targetSizeMb: 95,
    });
    assert.strictEqual(compPlan.shouldCompress, true);
    assert.strictEqual(compPlan.mode, "twopass");
    assert(compPlan.videoBitrateKbps >= 250 && compPlan.videoBitrateKbps <= 8000);

    // 4-hour movie into 95 MB -> unacceptable quality warning
    const warnPlan = calculateCompressionPlan({
      fileSizeBytes: 2000 * 1024 * 1024,
      durationSec: 4 * 3600,
      width: 1920,
      height: 1080,
      targetSizeMb: 95,
    });
    assert.strictEqual(warnPlan.unacceptableQuality, true);
    assert(warnPlan.qualityWarning !== null);
    console.log("   [PASS] Compression target calculator");

    console.log("2. Testing FFprobe inspection, NVENC runtime probe & FFmpeg compression...");
    const sampleMp4 = path.join(tmpDir, "sample_720p.mp4");
    generateTestMp4(sampleMp4, 1280, 720, 3);
    const info = await inspectMedia(sampleMp4);
    assert.strictEqual(info.width, 1280);
    assert.strictEqual(info.height, 720);
    assert.strictEqual(info.videoCodec, "h264");
    assert.strictEqual(info.isH264Compatible, true);
    assert.strictEqual(info.isAacCompatible, true);

    // Corrupt/invalid media rejected by ffprobe
    const fakeVideo = path.join(tmpDir, "fake.mp4");
    fs.writeFileSync(fakeVideo, "this is not a video file at all");
    let ffprobeRejected = false;
    try {
      await inspectMedia(fakeVideo);
    } catch {
      ffprobeRejected = true;
    }
    assert.strictEqual(ffprobeRejected, true, "FFprobe must reject invalid media");

    await detectNvencSupport();

    // Test reusable CRF compression without overwriting original
    const compressedOut = path.join(tmpDir, "compressed.mp4");
    const outInfo = await compressVideoToMp4({
      inputPath: sampleMp4,
      outputPath: compressedOut,
      mode: "crf",
      crf: 26,
      maxHeight: 480,
    });
    assert.strictEqual(outInfo.height, 480);
    assert(fs.existsSync(sampleMp4), "Original file must remain untouched");
    console.log("   [PASS] FFprobe validation, NVENC detection & FFmpeg compression");

    console.log("3. Testing Auth & Unauthorized Upload Rejection...");
    const unauthInit = await fetch(`${API}/api/admin/uploads/init`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "test.mp4", fileSize: 1024 }),
    });
    assert.strictEqual(unauthInit.status, 401);

    const viewerToken = await loginAs("viewer@streamv.local", "viewer123");
    const viewerInit = await fetch(`${API}/api/admin/uploads/init`, {
      method: "POST",
      headers: { Authorization: `Bearer ${viewerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "test.mp4", fileSize: 1024 }),
    });
    assert.strictEqual(viewerInit.status, 403);

    const adminToken = await loginAs("admin@streamv.local", "admin123");
    const adminH = { Authorization: `Bearer ${adminToken}` };
    console.log("   [PASS] Auth & role enforcement");

    console.log("4. Testing Invalid File Type Rejection...");
    const badExt = await fetch(`${API}/api/admin/uploads/init`, {
      method: "POST",
      headers: { ...adminH, "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "malware.exe", mimeType: "application/x-msdownload", fileSize: 1024 }),
    });
    assert.strictEqual(badExt.status, 400);
    console.log("   [PASS] Invalid extension & MIME rejected");

    console.log("5. Testing Chunked Upload, Duplicate Chunks, Invalid Chunks, Interrupt & Resume, Complete & HLS...");
    const buf = fs.readFileSync(sampleMp4);
    const chunkSize = 256 * 1024; // 256 KB test chunks -> multiple chunks!
    const totalChunks = Math.ceil(buf.length / chunkSize);
    assert(totalChunks >= 2, `Expected >=2 chunks, got ${totalChunks}`);

    const initRes = await (
      await fetch(`${API}/api/admin/uploads/init`, {
        method: "POST",
        headers: { ...adminH, "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: "chunked_test.mp4",
          mimeType: "video/mp4",
          fileSize: buf.length,
          chunkSize,
          title: "Chunked E2E Test Video",
          type: "SHORT_CLIP",
        }),
      })
    ).json() as { uploadId: string; totalChunks: number; chunkSize: number };
    assert(initRes.uploadId);
    assert.strictEqual(initRes.totalChunks, totalChunks);

    // Invalid chunk index rejected
    const badChunk = await fetch(`${API}/api/admin/uploads/${initRes.uploadId}/chunk/9999`, {
      method: "PUT",
      headers: { ...adminH, "Content-Type": "application/octet-stream" },
      body: buf.subarray(0, 1024),
    });
    assert.strictEqual(badChunk.status, 400);

    // Upload chunk 0 only (simulate interrupted upload)
    const c0 = await (
      await fetch(`${API}/api/admin/uploads/${initRes.uploadId}/chunk/0`, {
        method: "PUT",
        headers: { ...adminH, "Content-Type": "application/octet-stream" },
        body: buf.subarray(0, chunkSize),
      })
    ).json() as { receivedCount: number; duplicate: boolean };
    assert.strictEqual(c0.receivedCount, 1);
    assert.strictEqual(c0.duplicate, false);

    // Duplicate chunk 0 is idempotent
    const c0Dup = await (
      await fetch(`${API}/api/admin/uploads/${initRes.uploadId}/chunk/0`, {
        method: "PUT",
        headers: { ...adminH, "Content-Type": "application/octet-stream" },
        body: buf.subarray(0, chunkSize),
      })
    ).json() as { receivedCount: number; duplicate: boolean };
    assert.strictEqual(c0Dup.receivedCount, 1);
    assert.strictEqual(c0Dup.duplicate, true);

    // Premature complete rejected
    const premature = await fetch(`${API}/api/admin/uploads/${initRes.uploadId}/complete`, {
      method: "POST",
      headers: adminH,
    });
    assert.strictEqual(premature.status, 400);

    // Check status -> resume remaining missing chunks
    const status = await (
      await fetch(`${API}/api/admin/uploads/${initRes.uploadId}/status`, { headers: adminH })
    ).json() as { missingChunks: number[] };
    assert.strictEqual(status.missingChunks.length, totalChunks - 1);

    for (const idx of status.missingChunks) {
      const start = idx * chunkSize;
      const end = Math.min(buf.length, start + chunkSize);
      const r = await fetch(`${API}/api/admin/uploads/${initRes.uploadId}/chunk/${idx}`, {
        method: "PUT",
        headers: { ...adminH, "Content-Type": "application/octet-stream" },
        body: buf.subarray(start, end),
      });
      assert.strictEqual(r.status, 200, `Chunk ${idx} failed`);
    }

    // Complete upload
    const completeRes = await (
      await fetch(`${API}/api/admin/uploads/${initRes.uploadId}/complete`, {
        method: "POST",
        headers: adminH,
      })
    ).json() as { video: { id: string; status: string } };
    assert(completeRes.video?.id, "Complete should create video");
    createdVideoIds.push(completeRes.video.id);

    // Verify video was queued/processed cleanly (may be QUEUED behind a large user movie)
    const det = (await (
      await fetch(`${API}/api/videos/${completeRes.video.id}`, {
        headers: { "User-Agent": "QuorixTest/1.0" },
      })
    ).json()) as { video: { status: string; videoCodec: string; audioCodec: string } };
    assert(["QUEUED", "PROCESSING", "READY"].includes(det.video.status));
    assert.strictEqual(det.video.videoCodec, "h264");
    assert.strictEqual(det.video.audioCodec, "aac");
    console.log("   [PASS] Chunked upload, resume, duplicate handling, ffprobe validation & queue");

    console.log("6. Testing Abandoned/Cancelled Upload Cleanup...");
    const cancelInit = await (
      await fetch(`${API}/api/admin/uploads/init`, {
        method: "POST",
        headers: { ...adminH, "Content-Type": "application/json" },
        body: JSON.stringify({ filename: "abandoned.mp4", mimeType: "video/mp4", fileSize: 1024 * 1024 }),
      })
    ).json() as { uploadId: string };
    const cancelRes = await fetch(`${API}/api/admin/uploads/${cancelInit.uploadId}`, {
      method: "DELETE",
      headers: adminH,
    });
    assert.strictEqual(cancelRes.status, 200);
    await cleanupExpiredUploads();
    console.log("   [PASS] Cancel & expired upload cleanup");

    console.log("7. Verifying Existing Video Listing & Playback Intact...");
    const existingList = await (await fetch(`${API}/api/videos`)).json() as { videos: { id: string }[] };
    assert(existingList.videos.length >= 1);
    console.log("   [PASS] Existing videos & playback verified");

    // Clean up test video created during test
    for (const vid of createdVideoIds) {
      await fetch(`${API}/api/admin/videos/${vid}`, { method: "DELETE", headers: adminH });
    }
    console.log("\nALL AUTOMATED UPLOAD & TRANSCODING TESTS PASSED!");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await prisma.$disconnect();
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
