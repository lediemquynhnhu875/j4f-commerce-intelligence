import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { Auth } from "@/page/auth";
import { WorkspaceSkeleton } from "@/components/layout/workspace-skeleton";

type Props = { children: ReactNode; params: Promise<{ role: string }> };

async function RoleWorkspace({ children, params }: Props) {
  const { role } = await params;
  if (role !== "user" && role !== "admin") notFound();
  return <Auth key={role} role={role}>{children}</Auth>;
}

export default function Layout(props: Props) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <RoleWorkspace {...props} />
    </Suspense>
  );
}
