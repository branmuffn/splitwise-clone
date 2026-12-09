import type { Metadata } from "next";
import { AuthForm } from "../auth/auth-form";

export const metadata: Metadata = { title: "Create your account" };

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
