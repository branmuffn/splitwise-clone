import type { Metadata } from "next";
import { LoginLanding } from "../auth/login-landing";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return <LoginLanding />;
}
