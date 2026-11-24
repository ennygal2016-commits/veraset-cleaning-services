"use client";

import * as React from "react";
import { KeyRound, Plus } from "lucide-react";

import { FormDialog } from "@/components/admin/support/ticket-actions";
import { Button } from "@/components/ui/button";
import { createKeyAction, moveKeyAction } from "@/server/actions/inventory";

import { nativeSelectClass as sel } from "../leads/native-select";
import { SignaturePad } from "./signature-pad";

const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
type Opt = { id: string; name: string };

/** Sign-out / sign-in with signature; return to client and report lost with a note. */
export function KeyActions({
  keyId,
  tag,
  status,
  holder,
  staff,
  jobs,
}: {
  keyId: string;
  tag: string;
  status: string;
  holder: string | null;
  staff: Opt[];
  jobs: Opt[];
}) {
  const [sig, setSig] = React.useState("");
  const [name, setName] = React.useState(holder ?? "");
  const signFields = (
    <>
      <label className={field}>
        Name of the person signing
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={120}
          className={sel}
          autoComplete="off"
        />
      </label>
      <div className={field}>
        <span>Signature</span>
        <SignaturePad id={`sig-${keyId}`} name={name} onChange={setSig} />
      </div>
    </>
  );
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={`Actions for key ${tag}`}>
      {status === "IN_OFFICE" && (
        <FormDialog
          trigger={
            <Button size="sm">
              <KeyRound aria-hidden /> Sign out
            </Button>
          }
          title={`Sign out ${tag}`}
          description="The cleaner signs for the key. Keys out more than 24 hours alert the office."
          submitLabel="Sign out"
          submit={(fd) =>
            moveKeyAction({
              keyId,
              action: "out",
              staffId: String(fd.get("staffId") ?? ""),
              jobId: String(fd.get("jobId") ?? ""),
              signature: sig,
              signedName: name,
              note: String(fd.get("note") ?? ""),
            })
          }
        >
          <label className={field}>
            Cleaner
            <select
              name="staffId"
              required
              className={sel}
              defaultValue=""
              onChange={(e) => setName(staff.find((s) => s.id === e.target.value)?.name ?? "")}
            >
              <option value="">Choose…</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {jobs.length > 0 && (
            <label className={field}>
              For visit (optional)
              <select name="jobId" className={sel} defaultValue="">
                <option value="">—</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={field}>
            Note
            <input name="note" maxLength={300} className={sel} />
          </label>
          {signFields}
        </FormDialog>
      )}
      {status === "CHECKED_OUT" && (
        <FormDialog
          trigger={<Button size="sm">Sign in</Button>}
          title={`Sign in ${tag}`}
          description={`Returned by ${holder ?? "the holder"}. They sign to confirm.`}
          submitLabel="Sign in"
          submit={(fd) =>
            moveKeyAction({
              keyId,
              action: "in",
              signature: sig,
              signedName: name,
              note: String(fd.get("note") ?? ""),
            })
          }
        >
          <label className={field}>
            Note
            <input name="note" maxLength={300} className={sel} />
          </label>
          {signFields}
        </FormDialog>
      )}
      {status === "IN_OFFICE" && (
        <FormDialog
          trigger={
            <Button size="sm" variant="ghost">
              Return to client
            </Button>
          }
          title={`Return ${tag} to the client`}
          description="For example when a client leaves or changes entry method."
          submitLabel="Mark returned"
          submit={(fd) =>
            moveKeyAction({ keyId, action: "return", note: String(fd.get("note") ?? "") })
          }
        >
          <label className={field}>
            Who received it, how
            <input name="note" required minLength={3} maxLength={300} className={sel} />
          </label>
        </FormDialog>
      )}
      {(status === "IN_OFFICE" || status === "CHECKED_OUT") && (
        <FormDialog
          trigger={
            <Button size="sm" variant="ghost" className="text-coral">
              Report lost
            </Button>
          }
          title={`Report ${tag} lost`}
          description="The office is alerted; tell the client and consider re-keying."
          submitLabel="Report lost"
          submit={(fd) =>
            moveKeyAction({ keyId, action: "lost", note: String(fd.get("note") ?? "") })
          }
        >
          <label className={field}>
            What happened
            <input name="note" required minLength={3} maxLength={300} className={sel} />
          </label>
        </FormDialog>
      )}
    </div>
  );
}

/** Register a client's key for one of their properties (tag assigned automatically). */
export function AddKeyDialog({ properties }: { properties: Opt[] }) {
  return (
    <FormDialog
      trigger={
        <Button size="sm">
          <Plus aria-hidden /> Add key
        </Button>
      }
      title="Register a client key"
      description="A tag number (K-0001…) is assigned. Write the tag on the key, never the address."
      submitLabel="Add key"
      submit={(fd) =>
        createKeyAction({
          propertyId: String(fd.get("propertyId") ?? ""),
          description: String(fd.get("description") ?? ""),
        })
      }
    >
      <label className={field}>
        Property
        <select name="propertyId" required className={sel} defaultValue="">
          <option value="">Choose…</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        Description
        <input name="description" maxLength={120} placeholder="2 keys + fob" className={sel} />
      </label>
    </FormDialog>
  );
}
