import { Server as SocketIOServer, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { prisma } from "../prisma";
import { config } from "../config";

interface Participant {
  socketId: string;
  userId: string | null;
  username: string;
  avatarColor: string;
  isHost: boolean;
}

interface RoomState {
  code: string;
  partyId: string;
  hostId: string;
  videoId: string;
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  updatedAt: number;
  allowGuestsControl: boolean;
  participants: Map<string, Participant>;
}

const rooms = new Map<string, RoomState>();

function getLiveTime(room: RoomState): number {
  if (!room.isPlaying) return room.currentTime;
  const elapsedSec = (Date.now() - room.updatedAt) / 1000;
  return Math.max(0, room.currentTime + elapsedSec * room.playbackRate);
}

function serializeParticipants(room: RoomState) {
  return Array.from(room.participants.values()).map((p) => ({
    socketId: p.socketId,
    userId: p.userId,
    username: p.username,
    avatarColor: p.avatarColor,
    isHost: p.isHost,
  }));
}

function serializeRoomState(room: RoomState) {
  return {
    code: room.code,
    videoId: room.videoId,
    hostId: room.hostId,
    isPlaying: room.isPlaying,
    currentTime: getLiveTime(room),
    playbackRate: room.playbackRate,
    allowGuestsControl: room.allowGuestsControl,
    serverTimestamp: Date.now(),
    participants: serializeParticipants(room),
  };
}

async function resolveSocketUser(socket: Socket) {
  try {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      socket.handshake.headers.cookie
        ?.split(";")
        .map((c) => c.trim())
        .find((c) => c.startsWith("streamv_token="))
        ?.split("=")[1];

    if (!token) return null;
    const payload = jwt.verify(token, config.jwtSecret) as { userId: string };
    return await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, username: true, avatarColor: true },
    });
  } catch {
    return null;
  }
}

export function registerWatchPartySockets(io: SocketIOServer) {
  io.on("connection", (socket) => {
    let joinedCode: string | null = null;

    socket.on("party:join", async (payload: { code: string; guestName?: string }) => {
      try {
        const code = (payload?.code || "").toUpperCase().trim();
        if (!code) return;

        const party = await prisma.watchParty.findUnique({
          where: { code },
          include: {
            messages: {
              orderBy: { createdAt: "desc" },
              take: 50,
            },
          },
        });

        if (!party) {
          socket.emit("party:error", { message: "Watch party not found" });
          return;
        }

        const authUser = await resolveSocketUser(socket);
        const username = authUser?.username || payload.guestName?.trim() || `Guest-${socket.id.slice(0, 4)}`;
        const avatarColor = authUser?.avatarColor || "#6366f1";
        const userId = authUser?.id || null;

        let room = rooms.get(code);
        if (!room) {
          room = {
            code,
            partyId: party.id,
            hostId: party.hostId,
            videoId: party.videoId,
            isPlaying: false,
            currentTime: 0,
            playbackRate: 1,
            updatedAt: Date.now(),
            allowGuestsControl: party.allowGuestsControl,
            participants: new Map(),
          };
          rooms.set(code, room);
        }

        // Leave previous room if any
        if (joinedCode && joinedCode !== code) {
          const prev = rooms.get(joinedCode);
          if (prev) {
            prev.participants.delete(socket.id);
            socket.leave(joinedCode);
            io.to(joinedCode).emit("party:participants", serializeParticipants(prev));
          }
        }

        joinedCode = code;
        socket.join(code);

        const participant: Participant = {
          socketId: socket.id,
          userId,
          username,
          avatarColor,
          isHost: userId !== null && userId === room.hostId,
        };
        room.participants.set(socket.id, participant);

        socket.emit("party:state", {
          ...serializeRoomState(room),
          messages: party.messages.reverse(),
          you: participant,
        });

        io.to(code).emit("party:participants", serializeParticipants(room));
        socket.to(code).emit("party:system", {
          message: `${username} joined the watch party`,
          createdAt: new Date().toISOString(),
        });
      } catch (err) {
        console.error("[WatchParty] join error:", err);
        socket.emit("party:error", { message: "Failed to join watch party" });
      }
    });

    const canControl = (room: RoomState): boolean => {
      const p = room.participants.get(socket.id);
      if (!p) return false;
      return p.isHost || room.allowGuestsControl;
    };

    socket.on("party:sync", (payload: { action: "play" | "pause" | "seek" | "rate"; currentTime: number; playbackRate?: number }) => {
      if (!joinedCode) return;
      const room = rooms.get(joinedCode);
      if (!room || !canControl(room)) return;

      const actor = room.participants.get(socket.id);
      const time = Math.max(0, Number(payload.currentTime) || 0);

      if (payload.action === "play") {
        room.isPlaying = true;
        room.currentTime = time;
        room.updatedAt = Date.now();
      } else if (payload.action === "pause") {
        room.isPlaying = false;
        room.currentTime = time;
        room.updatedAt = Date.now();
      } else if (payload.action === "seek") {
        room.currentTime = time;
        room.updatedAt = Date.now();
      } else if (payload.action === "rate" && payload.playbackRate) {
        room.currentTime = getLiveTime(room);
        room.playbackRate = Math.min(2, Math.max(0.5, Number(payload.playbackRate)));
        room.updatedAt = Date.now();
      }

      io.to(joinedCode).emit("party:sync", {
        action: payload.action,
        isPlaying: room.isPlaying,
        currentTime: room.currentTime,
        playbackRate: room.playbackRate,
        serverTimestamp: Date.now(),
        actor: actor?.username || "Host",
        senderSocketId: socket.id,
      });
    });

    socket.on("party:change-video", async (payload: { videoId: string }) => {
      if (!joinedCode) return;
      const room = rooms.get(joinedCode);
      if (!room || !canControl(room)) return;

      const video = await prisma.video.findUnique({ where: { id: payload.videoId } });
      if (!video) return;

      room.videoId = video.id;
      room.currentTime = 0;
      room.isPlaying = false;
      room.updatedAt = Date.now();

      await prisma.watchParty.update({
        where: { id: room.partyId },
        data: { videoId: video.id },
      });

      const actor = room.participants.get(socket.id);
      io.to(joinedCode).emit("party:video-changed", {
        videoId: video.id,
        title: video.title,
        actor: actor?.username || "Host",
      });
    });

    socket.on("party:toggle-guest-control", async (payload: { allow: boolean }) => {
      if (!joinedCode) return;
      const room = rooms.get(joinedCode);
      if (!room) return;
      const p = room.participants.get(socket.id);
      if (!p?.isHost) return;

      room.allowGuestsControl = Boolean(payload.allow);
      await prisma.watchParty.update({
        where: { id: room.partyId },
        data: { allowGuestsControl: room.allowGuestsControl },
      });
      io.to(joinedCode).emit("party:permissions", {
        allowGuestsControl: room.allowGuestsControl,
      });
    });

    socket.on("party:chat", async (payload: { content: string }) => {
      if (!joinedCode) return;
      const room = rooms.get(joinedCode);
      if (!room) return;
      const p = room.participants.get(socket.id);
      if (!p) return;

      const content = (payload?.content || "").trim().slice(0, 500);
      if (!content) return;

      const msg = await prisma.watchPartyMessage.create({
        data: {
          partyId: room.partyId,
          userId: p.userId,
          username: p.username,
          content,
        },
      });

      io.to(joinedCode).emit("party:chat", {
        id: msg.id,
        userId: msg.userId,
        username: msg.username,
        avatarColor: p.avatarColor,
        content: msg.content,
        createdAt: msg.createdAt,
      });
    });

    socket.on("party:reaction", (payload: { emoji: string }) => {
      if (!joinedCode) return;
      const room = rooms.get(joinedCode);
      if (!room) return;
      const p = room.participants.get(socket.id);
      if (!p) return;
      const emoji = (payload?.emoji || "").slice(0, 8);
      if (!emoji) return;
      io.to(joinedCode).emit("party:reaction", {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        emoji,
        username: p.username,
      });
    });

    socket.on("disconnect", () => {
      if (!joinedCode) return;
      const room = rooms.get(joinedCode);
      if (!room) return;
      const p = room.participants.get(socket.id);
      room.participants.delete(socket.id);
      io.to(joinedCode).emit("party:participants", serializeParticipants(room));
      if (p) {
        socket.to(joinedCode).emit("party:system", {
          message: `${p.username} left the watch party`,
          createdAt: new Date().toISOString(),
        });
      }
      if (room.participants.size === 0) {
        rooms.delete(joinedCode);
      }
    });
  });
}

export function getActiveRoomCount(code: string): number {
  return rooms.get(code)?.participants.size || 0;
}
