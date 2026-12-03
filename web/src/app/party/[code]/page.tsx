"use client";

import React, { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { io, Socket } from "socket.io-client";
import {
  Users,
  Send,
  Copy,
  Check,
  Crown,
  Lock,
  Unlock,
  Film,
} from "lucide-react";
import { API_URL, apiFetch, mediaUrl, Video } from "@/lib/api";
import { HlsPlayer, HlsPlayerHandle } from "@/components/HlsPlayer";
import { useAuth } from "@/components/AuthContext";

interface Participant {
  socketId: string;
  userId: string | null;
  username: string;
  avatarColor: string;
  isHost: boolean;
}

interface ChatMsg {
  id: string;
  username: string;
  content: string;
  avatarColor?: string;
  system?: boolean;
  createdAt: string;
}

interface PartyDetail {
  id: string;
  code: string;
  name: string;
  hostId: string;
  allowGuestsControl: boolean;
  host: { id: string; username: string; avatarColor: string };
  video: Video;
}

const REACTIONS = ["🔥", "😂", "❤️", "😮", "👏"];

export default function WatchPartyRoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = (params.code || "").toUpperCase();
  const { user, loading: authLoading } = useAuth();

  const playerRef = useRef<HlsPlayerHandle>(null);
  const socketRef = useRef<Socket | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [party, setParty] = useState<PartyDetail | null>(null);
  const [availableVideos, setAvailableVideos] = useState<Video[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [allowGuestsControl, setAllowGuestsControl] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [copied, setCopied] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<{ id: string; emoji: string; username: string }[]>([]);
  const [error, setError] = useState("");

  const loadPartyMeta = async () => {
    try {
      const res = await apiFetch<{ party: PartyDetail; availableVideos: Video[] }>(
        `/api/parties/${code}`
      );
      setParty(res.party);
      setAvailableVideos(res.availableVideos);
      setAllowGuestsControl(res.party.allowGuestsControl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Watch party not found");
    }
  };

  useEffect(() => {
    if (!authLoading && !user && code) {
      router.replace(`/login?next=${encodeURIComponent(`/party/${code}`)}`);
    }
  }, [authLoading, user, code, router]);

  useEffect(() => {
    if (!code || authLoading || !user) return;
    loadPartyMeta();
  }, [code, authLoading, user]);

  useEffect(() => {
    if (!code) return;

    const token = typeof window !== "undefined" ? localStorage.getItem("streamv_token") : null;
    const socket = io(API_URL || undefined, {
      withCredentials: true,
      auth: { token },
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("party:join", { code });
    });

    socket.on("party:state", (state) => {
      setParticipants(state.participants || []);
      setAllowGuestsControl(Boolean(state.allowGuestsControl));
      setIsHost(Boolean(state.you?.isHost));
      if (state.messages) {
        setMessages(state.messages);
      }

      // Sync video to current room state after player mounts
      setTimeout(() => {
        if (state.isPlaying) {
          playerRef.current?.playRemote(state.currentTime, state.playbackRate);
        } else {
          playerRef.current?.pauseRemote(state.currentTime);
        }
      }, 450);
    });

    socket.on("party:participants", (list: Participant[]) => {
      setParticipants(list);
    });

    socket.on("party:sync", (ev) => {
      if (ev.senderSocketId === socket.id) return;
      if (ev.action === "play") {
        playerRef.current?.playRemote(ev.currentTime, ev.playbackRate);
      } else if (ev.action === "pause") {
        playerRef.current?.pauseRemote(ev.currentTime);
      } else if (ev.action === "seek") {
        playerRef.current?.seekRemote(ev.currentTime);
      } else if (ev.action === "rate") {
        playerRef.current?.setRateRemote(ev.playbackRate);
      }
    });

    socket.on("party:video-changed", (ev) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          username: "System",
          content: `${ev.actor} switched video to "${ev.title}"`,
          system: true,
          createdAt: new Date().toISOString(),
        },
      ]);
      loadPartyMeta();
    });

    socket.on("party:permissions", (ev) => {
      setAllowGuestsControl(Boolean(ev.allowGuestsControl));
    });

    socket.on("party:chat", (msg: ChatMsg) => {
      setMessages((prev) => [...prev, msg]);
    });

    socket.on("party:system", (ev: { message: string; createdAt: string }) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}-${Math.random()}`,
          username: "System",
          content: ev.message,
          system: true,
          createdAt: ev.createdAt,
        },
      ]);
    });

    socket.on("party:reaction", (r: { id: string; emoji: string; username: string }) => {
      setFloatingReactions((prev) => [...prev, r]);
      setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((item) => item.id !== r.id));
      }, 2500);
    });

    socket.on("party:error", (ev: { message: string }) => {
      setError(ev.message);
    });

    return () => {
      socket.disconnect();
    };
  }, [code, user?.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const canControl = isHost || allowGuestsControl;

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const content = chatInput.trim();
    if (!content) return;
    socketRef.current?.emit("party:chat", { content });
    setChatInput("");
  };

  const copyInvite = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-10 text-center text-sm text-red-200">
        {error}
      </div>
    );
  }

  if (!party) {
    return <div className="h-[460px] animate-pulse rounded-2xl bg-zinc-900" />;
  }

  return (
    <div className="space-y-4">
      {/* Room Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-5 py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-fuchsia-600/20 px-2 py-0.5 font-mono text-xs font-bold text-fuchsia-300">
              ROOM {party.code}
            </span>
            <h1 className="text-lg font-bold text-white">{party.name}</h1>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            Now Playing: <span className="font-medium text-zinc-200">{party.video.title}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isHost && (
            <button
              onClick={() =>
                socketRef.current?.emit("party:toggle-guest-control", {
                  allow: !allowGuestsControl,
                })
              }
              className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                allowGuestsControl
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                  : "border-zinc-700 bg-zinc-900 text-zinc-300"
              }`}
            >
              {allowGuestsControl ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              {allowGuestsControl ? "Everyone Can Control" : "Host Control Only"}
            </button>
          )}

          <button
            onClick={copyInvite}
            className="flex items-center gap-1.5 rounded-full bg-fuchsia-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-fuchsia-500"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Invite Link Copied!" : "Invite Friends"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Synced Video Player + Switcher */}
        <div className="space-y-4 lg:col-span-2">
          <div className="relative">
            {(party.video.signedStreamUrl || party.video.hlsMasterPath) && (
              <HlsPlayer
                ref={playerRef}
                src={mediaUrl(party.video.signedStreamUrl || party.video.hlsMasterPath)}
                poster={mediaUrl(party.video.thumbnailPath)}
                canControl={canControl}
                watermarkText={user?.username}
                onUserPlay={(t) => socketRef.current?.emit("party:sync", { action: "play", currentTime: t })}
                onUserPause={(t) => socketRef.current?.emit("party:sync", { action: "pause", currentTime: t })}
                onUserSeek={(t) => socketRef.current?.emit("party:sync", { action: "seek", currentTime: t })}
                onUserRate={(rate, t) =>
                  socketRef.current?.emit("party:sync", { action: "rate", currentTime: t, playbackRate: rate })
                }
              />
            )}

            {/* Floating live reactions */}
            <div className="pointer-events-none absolute bottom-16 right-6 flex flex-col gap-2">
              {floatingReactions.map((r) => (
                <div
                  key={r.id}
                  className="animate-bounce rounded-full bg-black/75 px-3 py-1 text-sm shadow-lg backdrop-blur-sm"
                >
                  <span>{r.emoji}</span>{" "}
                  <span className="text-[11px] font-medium text-zinc-300">{r.username}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Reaction Bar & Video Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3.5">
            <div className="flex items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-zinc-400">React:</span>
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => socketRef.current?.emit("party:reaction", { emoji })}
                  className="rounded-lg bg-zinc-800/80 px-2.5 py-1 text-base transition hover:scale-110 hover:bg-zinc-700"
                >
                  {emoji}
                </button>
              ))}
            </div>

            {canControl && availableVideos.length > 1 && (
              <div className="flex items-center gap-2">
                <Film className="h-4 w-4 text-fuchsia-400" />
                <select
                  value={party.video.id}
                  onChange={(e) =>
                    socketRef.current?.emit("party:change-video", { videoId: e.target.value })
                  }
                  className="max-w-[240px] rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-fuchsia-500"
                >
                  {availableVideos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.series?.title ? `${v.series.title} - ` : ""}
                      {v.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Live Chat & Online Friends */}
        <div className="flex h-[400px] flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60 lg:h-[540px]">
          {/* Online Participants */}
          <div className="border-b border-zinc-800 p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
                <Users className="h-3.5 w-3.5 text-fuchsia-400" />
                Watching Together ({participants.length})
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {participants.map((p) => (
                <span
                  key={p.socketId}
                  className="inline-flex items-center gap-1 rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs font-medium text-zinc-200"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: p.avatarColor }}
                  />
                  {p.username}
                  {p.isHost && <Crown className="h-3 w-3 text-amber-400" />}
                </span>
              ))}
            </div>
          </div>

          {/* Chat Feed */}
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
            {messages.length === 0 ? (
              <p className="py-10 text-center text-xs text-zinc-500">
                Say hi to your friends! Playback is synced in real time.
              </p>
            ) : (
              messages.map((m) =>
                m.system ? (
                  <p key={m.id} className="text-center text-[11px] italic text-zinc-500">
                    {m.content}
                  </p>
                ) : (
                  <div key={m.id} className="rounded-xl bg-zinc-950/70 px-3 py-2 text-xs">
                    <span className="font-bold text-fuchsia-300">{m.username}: </span>
                    <span className="text-zinc-200">{m.content}</span>
                  </div>
                )
              )
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Chat Input */}
          <form onSubmit={sendChat} className="flex gap-2 border-t border-zinc-800 p-3">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Send a message..."
              className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-fuchsia-500"
            />
            <button
              type="submit"
              className="flex items-center justify-center rounded-xl bg-fuchsia-600 px-3.5 text-white transition hover:bg-fuchsia-500"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
