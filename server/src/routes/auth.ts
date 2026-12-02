import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../prisma";
import { requireAuth, signToken } from "../middleware/auth";
import { config } from "../config";

const router = Router();

const AVATAR_COLORS = ["#ec4899", "#8b5cf6", "#06b6d4", "#10b981", "#f59e0b", "#ef4444", "#3b82f6"];
const PRESET_AVATARS = Array.from(
  { length: 12 },
  (_, i) => `/avatars/avatar-${String(i + 1).padStart(2, "0")}.svg`
);

const registerSchema = z.object({
  email: z.string().email(),
  username: z.string().min(2).max(30),
  password: z.string().min(6).max(100),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const updateProfileSchema = z.object({
  username: z.string().min(2).max(30).optional(),
  bio: z.string().max(300).optional(),
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  avatarPath: z
    .union([
      z.null(),
      z.string().refine((val) => PRESET_AVATARS.includes(val), {
        message: "Please select one of the available preset avatars",
      }),
    ])
    .optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6).max(100),
});

const userSelect = {
  id: true,
  email: true,
  username: true,
  role: true,
  avatarColor: true,
  avatarPath: true,
  bio: true,
  createdAt: true,
};

function setAuthCookie(res: import("express").Response, token: string) {
  res.cookie("streamv_token", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.cookieSecure,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

router.post("/register", async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid input" });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const username = parsed.data.username.trim();

    const existing = await prisma.user.findFirst({
      where: { OR: [{ email }, { username }] },
    });
    if (existing) {
      res.status(409).json({
        error: existing.email === email ? "Email is already registered" : "Username is already taken",
      });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    const avatarPath = PRESET_AVATARS[Math.floor(Math.random() * PRESET_AVATARS.length)];

    const user = await prisma.user.create({
      data: { email, username, passwordHash, avatarColor, avatarPath },
      select: userSelect,
    });

    const token = signToken(user.id);
    setAuthCookie(res, token);
    res.status(201).json({ user, token });
  } catch (err) {
    console.error("[Auth] register error:", err);
    res.status(500).json({ error: "Registration failed" });
  }
});

router.post("/login", async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Valid email and password are required" });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const token = signToken(user.id);
    setAuthCookie(res, token);
    res.json({
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
        avatarColor: user.avatarColor,
        avatarPath: user.avatarPath,
        bio: user.bio,
        createdAt: user.createdAt,
      },
      token,
    });
  } catch (err) {
    console.error("[Auth] login error:", err);
    res.status(500).json({ error: "Login failed" });
  }
});

router.post("/logout", (_req, res) => {
  res.clearCookie("streamv_token");
  res.json({ ok: true });
});

router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// ===================== USER PROFILE ENDPOINTS =====================

router.get("/profile", requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        ...userSelect,
        _count: {
          select: {
            favorites: true,
            watchHistory: true,
            hostedParties: true,
          },
        },
      },
    });
    res.json({ user });
  } catch (err) {
    console.error("[Profile] get error:", err);
    res.status(500).json({ error: "Failed to load profile" });
  }
});

// Update profile details & preset avatar (email is intentionally immutable)
router.patch("/profile", requireAuth, async (req, res) => {
  try {
    if (req.body.email !== undefined) {
      res.status(400).json({ error: "Email address cannot be changed" });
      return;
    }

    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid profile details" });
      return;
    }

    const data: Record<string, unknown> = {};
    if (parsed.data.username !== undefined) {
      const cleanName = parsed.data.username.trim();
      const taken = await prisma.user.findFirst({
        where: { username: cleanName, id: { not: req.user!.id } },
      });
      if (taken) {
        res.status(409).json({ error: "Username is already taken" });
        return;
      }
      data.username = cleanName;
    }
    if (parsed.data.bio !== undefined) {
      data.bio = parsed.data.bio.trim();
    }
    if (parsed.data.avatarColor !== undefined) {
      data.avatarColor = parsed.data.avatarColor;
    }
    if (parsed.data.avatarPath !== undefined) {
      data.avatarPath = parsed.data.avatarPath;
    }

    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data,
      select: userSelect,
    });

    res.json({ user });
  } catch (err) {
    console.error("[Profile] update error:", err);
    res.status(500).json({ error: "Failed to update profile" });
  }
});

router.post("/change-password", requireAuth, async (req, res) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid password input" });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const matches = await bcrypt.compare(parsed.data.currentPassword, user.passwordHash);
    if (!matches) {
      res.status(400).json({ error: "Current password is incorrect" });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("[Profile] change password error:", err);
    res.status(500).json({ error: "Failed to change password" });
  }
});

export default router;
