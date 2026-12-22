"use client";

import { unstable_rethrow, usePathname, useRouter } from "next/navigation";
import { Component, startTransition } from "react";
import { Button, ButtonLink, Card } from "./ui";

// A page that breaks keeps the green bar, says what to check and has two ways on (Brian picked T5 A, 2026-12-22; it was the
// framework's plain "This page couldn't load"). Used inside PageShell and by app/error.tsx.
export function ErrorCard({ digest, retry }: { digest?: string; retry: () => void }) {
  return (
    <Card className="space-y-3" role="alert">
      <h1 className="text-xl font-semibold">Something went wrong on this page</h1>
      <p className="text-sm text-gray-600">Try again in a moment. If you were saving something, check if it was saved before you enter it again.</p>
      <Button type="button" onClick={retry} className="w-full py-3 text-base">Try again</Button>
      <ButtonLink href="/" variant="secondary" className="w-full py-3 text-base">Go to your groups</ButtonLink>
      {digest && <p className="text-xs text-gray-500">Error {digest}</p>}
    </Card>
  );
}

type Props = { children: React.ReactNode; path: string; refresh: () => void };
type State = { error: (Error & { digest?: string }) | null; path: string };
class Boundary extends Component<Props, State> {
  state: State = { error: null, path: this.props.path };
  static getDerivedStateFromError(error: Error) {
    unstable_rethrow(error); // a redirect or "not found" isn't a broken page: Next takes care of those
    return { error };
  }
  static getDerivedStateFromProps(props: Props, state: State): State | null {
    return props.path === state.path ? null : { error: null, path: props.path };
  }
  retry = () => startTransition(() => { this.props.refresh(); this.setState({ error: null }); });
  render() {
    return this.state.error ? <ErrorCard digest={this.state.error.digest} retry={this.retry} /> : this.props.children;
  }
}
export function PageErrors({ children }: { children: React.ReactNode }) {
  const router = useRouter(), path = usePathname();
  return <Boundary path={path} refresh={() => router.refresh()}>{children}</Boundary>;
}
