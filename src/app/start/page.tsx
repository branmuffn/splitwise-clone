import type { Metadata } from "next";
import { StartForm } from "./start-form";

export const metadata: Metadata = { title: "Start now" };

export default function StartPage() {
  return <StartForm />;
}
