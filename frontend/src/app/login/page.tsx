import { Suspense } from "react";
import { LiveLogin } from "@/components/live-login";

export default function Page() {
  return (
    <Suspense fallback={<main className="login-screen" />}>
      <LiveLogin />
    </Suspense>
  );
}
