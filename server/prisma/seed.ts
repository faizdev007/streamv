import "dotenv/config";
import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const adminEmail = "admin.stream@quorix.co.in";
  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });

  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash("lifequorix007", 10);
    await prisma.user.create({
      data: {
        email: adminEmail,
        username: "Admin",
        passwordHash,
        role: Role.ADMIN,
        avatarColor: "#ec4899",
      },
    });
    console.log("Seeded default admin account: admin.stream@quorix.co.in / lifequorix007");
  } else {
    console.log("Admin account already exists.");
  }

  const demoEmail = "faiz@streamv.co.in";
  const existingViewer = await prisma.user.findUnique({ where: { email: demoEmail } });
  if (!existingViewer) {
    const passwordHash = await bcrypt.hash("viewer123", 10);
    await prisma.user.create({
      data: {
        email: demoEmail,
        username: "AnimeFan",
        passwordHash,
        role: Role.USER,
        avatarColor: "#06b6d4",
      },
    });
    console.log("Seeded demo viewer account: faiz@streamv.co.in / viewer123");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
