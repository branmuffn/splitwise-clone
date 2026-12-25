import type { Metadata } from "next";
import { headers } from "next/headers";
import { ActionButton } from "@/components/action-button";
import { TWO } from "@/components/page-frame";
import { PageShell } from "@/components/page-shell";
import { LocalTime } from "@/components/local-time";
import { Avatar, Card, FormMessage, PageTop, SectionTitle } from "@/components/ui";
import { loadGroup } from "@/lib/group-data";
import { formatSignedMoney } from "@/lib/money";
import { deleteGroup, leaveGroup, regenerateCode, removeMember, updateGroupSettings } from "../../actions";
import { CopyCode, InviteLink } from "../../copy-code";
import { AddStandInForm, GroupSettingsForm } from "../../settings-form";
import { HandOver } from "../../hand-over";
import { addStandIn, claimStandIn, handOver } from "../../standin-actions";

export const metadata: Metadata = { title: "Group settings" };

export default function SettingsPage({ params, searchParams }: PageProps<"/groups/[id]/settings">) {
  return (
    <PageShell wide="computer">
      <Settings params={params} searchParams={searchParams} />
    </PageShell>
  );
}

const savedMessages: Record<string, string> = {
  "1": "Settings saved.",
  code: "New invite code and link created. The old ones no longer work.",
  removed: "Member removed.",
  removedcode: "Member removed. The old invite link and code no longer work: the new ones are below.",
  standin: "Added. They can take over their spot from the invite link.",
  handed: "Handed over. Those expenses can be edited and deleted again.",
};

async function Settings({ params, searchParams }: Pick<PageProps<"/groups/[id]/settings">, "params" | "searchParams">) {
  const { id } = await params;
  const { saved, stopped } = await searchParams;
  const { group, members, user, balances, left } = await loadGroup(id);
  const leftSomething = left.filter((p) => p.expenses + p.payments > 0);
  // A repeating expense stops when someone in it is removed (H4, 2026-12-22).
  const ended = /^removed/.test(String(saved)) && /^[1-9]\d?$/.test(String(stopped)) ? Number(stopped) : 0;
  const alsoStopped = ended === 1 ? " A repeating expense they were part of stopped repeating." : ended ? ` ${ended} repeating expenses they were part of stopped repeating.` : "";
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const owes = (uid: string) =>
    [...balances].map(([cur, m]) => ({ cur, cents: m.get(uid) ?? 0 })).filter((x) => x.cents !== 0);

  return (
    <>
      <PageTop href={`/groups/${id}`} back={group.name} />
      <h1 className="text-2xl font-semibold">Group settings</h1>
      {typeof saved === "string" && savedMessages[saved] && <FormMessage state={{ message: savedMessages[saved] + alsoStopped }} />}

      {/* Computers (P11): the name left, the invite code and the members at the right, the danger zone under the name. */}
      <div className={`space-y-4 sm:space-y-6 ${TWO.half} lg:grid-rows-[auto_1fr] lg:gap-y-6`}>
      <section className="min-w-0">
      <div className="max-lg:hidden"><SectionTitle>Name and currency</SectionTitle></div>
      <Card>
        <GroupSettingsForm action={updateGroupSettings.bind(null, id)} name={group.name} currency={group.default_currency} simplify={group.simplify_debts} />
      </Card>
      </section>

      <div className="min-w-0 space-y-4 sm:space-y-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
      <section id="invite">
        <SectionTitle>Invite code</SectionTitle>
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex flex-wrap items-center gap-2">
            <InviteLink url={`${origin}/join/${group.join_code}`} groupName={group.name} />
            <CopyCode code={group.join_code} />
          </span>
          <ActionButton
            action={regenerateCode.bind(null, id)}
            confirmText="Create a new code? The current code and invite link will stop working."
            pendingText="Creating…"
          >
            New code
          </ActionButton>
        </Card>
      </section>

      <section id="members">
        <SectionTitle>Members</SectionTitle>
        <Card pad="p-0" className="divide-y divide-gray-100">
          {members.map((m) => {
            const bal = owes(m.id);
            return (
              <div key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                <Avatar name={m.name} id={m.id} />
                <div className="min-w-0 flex-1">
                  <p className="min-w-0 break-words font-medium leading-snug">
                    {m.name}
                    {m.id === user.id && <span className="whitespace-nowrap text-gray-400"> (you)</span>}
                    {m.id === group.created_by && <span className="ml-2 inline-block whitespace-nowrap rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-500">creator</span>}
                    {m.standin && <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">not joined yet</span>}
                  </p>
                  <p className="break-words text-xs text-gray-500">
                    {m.standin ? "added by name" : m.email || "no email (name only)"}
                    {bal.length > 0 && <> · balance {bal.map((b) => formatSignedMoney(b.cents, b.cur)).join(", ")}</>}
                  </p>
                </div>
                {/* "That's me" for anyone but the person who added them */}
                {m.standin && m.addedBy !== user.id && (
                  <ActionButton
                    action={claimStandIn.bind(null, id, m.id)}
                    label={`That's me: ${m.name}`}
                    confirmText={`Are you ${m.name}? Everything logged for ${m.name} becomes yours, and ${m.name} disappears from the list.`}
                    variant="secondary"
                    className="text-xs max-sm:px-3 max-sm:text-sm"
                    pendingText="Moving…"
                  >
                    That&apos;s me
                  </ActionButton>
                )}
                {m.id !== user.id && (
                  <ActionButton
                    action={removeMember.bind(null, id, m.id)}
                    label={`Remove ${m.name}`}
                    confirmText={`Remove ${m.name} from the group?`}
                    variant="ghost"
                    className="text-xs max-sm:px-3 max-sm:text-sm"
                    pendingText="Removing…"
                  >
                    Remove
                  </ActionButton>
                )}
              </div>
            );
          })}
          <div className="px-4 py-4 sm:px-5">
            <AddStandInForm action={addStandIn.bind(null, id)} />
          </div>
        </Card>
        <p className="mt-2 px-1 text-xs text-gray-500">Members must be settled up (zero balance) before they can leave or be removed.</p>
      </section>

      {leftSomething.length > 0 && (
        <section id="left">
          <SectionTitle>People who left</SectionTitle>
          <Card pad="p-0" className="divide-y divide-gray-100">
            {leftSomething.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                <Avatar name={p.name} id={p.id} />
                <div className="min-w-0 flex-1">
                  <p className="min-w-0 break-words font-medium leading-snug">{p.name}</p>
                  <p className="break-words text-xs text-gray-500">
                    {p.left_at && <>left <LocalTime iso={p.left_at} withTime={false} /> · </>}{p.settled ? "settled up" : "not settled up"}
                  </p>
                </div>
                <HandOver action={handOver.bind(null, id, p.id, null)} person={p} members={members} me={user.id}>Hand over</HandOver>
              </div>
            ))}
          </Card>
          <p className="mt-2 px-1 text-xs text-gray-500">Give everything logged for them to someone else, so old expenses can be edited or deleted again.</p>
        </section>
      )}
      </div>

      <section className="min-w-0 lg:col-start-1">
        <SectionTitle>Danger zone</SectionTitle>
        <Card className="flex flex-wrap gap-3">
          <ActionButton
            action={leaveGroup.bind(null, id)}
            confirmText={members.length === 1 ? "You're the last member, so leaving deletes the group. Continue?" : "Leave this group?"}
            variant="danger"
            pendingText="Leaving…"
          >
            Leave group
          </ActionButton>
          {group.created_by === user.id && (
            <ActionButton
              action={deleteGroup.bind(null, id)}
              confirmText={`Delete “${group.name}” and all its expenses for everyone? This can't be undone.`}
              variant="danger"
              pendingText="Deleting…"
            >
              Delete group
            </ActionButton>
          )}
        </Card>
      </section>
      </div>
    </>
  );
}
