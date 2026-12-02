import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";

export async function GET() {
  const { user, errorResponse } = await requireApiAuth([
    "secretary",
    "department_user",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const where =
    user.role === "department_user" && user.departmentId
      ? { id: user.departmentId }
      : {};

  const departments = await prisma.department.findMany({
    where,
    orderBy: { name: "asc" },
  });

  return NextResponse.json({ departments });
}
