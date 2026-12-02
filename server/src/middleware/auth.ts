import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { prisma } from "../prisma";
import { Role } from "@prisma/client";

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  role: Role;
  avatarColor: string;
  avatarPath: string | null;
  bio: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(userId: string): string {
  return jwt.sign({ userId }, config.jwtSecret, { expiresIn: "30d" });
}

export function extractToken(req: Request): string | null {
  if (req.cookies?.streamv_token) {
    return req.cookies.streamv_token;
  }
  const auth = req.headers.authorization;
  if (auth && auth.startsWith("Bearer ")) {
    return auth.slice(7);
  }
  return null;
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractToken(req);
    if (!token) return next();
    const payload = jwt.verify(token, config.jwtSecret) as { userId: string };
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        avatarColor: true,
        avatarPath: true,
        bio: true,
      },
    });
    if (user) {
      req.user = user;
    }
  } catch {
    // Invalid or expired token; treat as anonymous
  }
  next();
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  await optionalAuth(req, res, () => {});
  if (!req.user) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  next();
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  await optionalAuth(req, res, () => {});
  if (!req.user) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  if (req.user.role !== Role.ADMIN) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  next();
}
