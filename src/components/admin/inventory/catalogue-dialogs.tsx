"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { FormDialog } from "@/components/admin/support/ticket-actions";
import { Button } from "@/components/ui/button";
import { saveLocationAction, saveSupplierAction } from "@/server/actions/inventory";

import { nativeSelectClass as sel } from "../leads/native-select";

const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
type Opt = { id: string; name: string };
type Supplier = {
  id: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  accountNumber: string | null;
};

export function SupplierDialog({ supplier }: { supplier?: Supplier }) {
  const s = supplier;
  return (
    <FormDialog
      trigger={
        s ? (
          <Button size="sm" variant="ghost">
            Edit<span className="sr-only"> {s.name}</span>
          </Button>
        ) : (
          <Button size="sm">
            <Plus aria-hidden /> Add supplier
          </Button>
        )
      }
      title={s ? `Edit ${s.name}` : "Add supplier"}
      description="Purchase orders are emailed to the supplier's email."
      submitLabel="Save"
      submit={(fd) => {
        const g = (k: string) => String(fd.get(k) ?? "");
        return saveSupplierAction({
          id: s?.id,
          name: g("name"),
          contactName: g("contactName"),
          email: g("email"),
          phone: g("phone"),
          website: g("website"),
          accountNumber: g("accountNumber"),
        });
      }}
    >
      <label className={field}>
        Name
        <input name="name" required minLength={2} defaultValue={s?.name} className={sel} />
      </label>
      <label className={field}>
        Contact
        <input name="contactName" defaultValue={s?.contactName ?? ""} className={sel} />
      </label>
      <label className={field}>
        Email for orders
        <input name="email" type="email" defaultValue={s?.email ?? ""} className={sel} />
      </label>
      <label className={field}>
        Phone
        <input name="phone" type="tel" defaultValue={s?.phone ?? ""} className={sel} />
      </label>
      <label className={field}>
        Website
        <input name="website" type="url" defaultValue={s?.website ?? ""} className={sel} />
      </label>
      <label className={field}>
        Our account number
        <input name="accountNumber" defaultValue={s?.accountNumber ?? ""} className={sel} />
      </label>
    </FormDialog>
  );
}

type Loc = {
  id: string;
  name: string;
  type: string;
  staffId: string | null;
  teamId: string | null;
  active: boolean;
};

export function LocationDialog({
  location,
  staff,
  teams,
}: {
  location?: Loc;
  staff: Opt[];
  teams: Opt[];
}) {
  const [type, setType] = React.useState(location?.type ?? "VAN");
  return (
    <FormDialog
      trigger={
        location ? (
          <Button size="sm" variant="ghost">
            Edit<span className="sr-only"> {location.name}</span>
          </Button>
        ) : (
          <Button size="sm">
            <Plus aria-hidden /> Add location
          </Button>
        )
      }
      title={location ? `Edit ${location.name}` : "Add a stock location"}
      description="Vans belong to a driver or a team: supplies issued to them land in their van."
      submitLabel="Save"
      submit={(fd) => {
        const g = (k: string) => String(fd.get(k) ?? "");
        return saveLocationAction({
          id: location?.id,
          name: g("name"),
          type: type as "VAN",
          staffId: g("staffId"),
          teamId: g("teamId"),
          active: fd.get("active") !== null,
        });
      }}
    >
      <label className={field}>
        Name
        <input
          name="name"
          required
          minLength={2}
          defaultValue={location?.name}
          placeholder="Van 3"
          className={sel}
        />
      </label>
      <label className={field}>
        Type
        <select className={sel} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="WAREHOUSE">Warehouse</option>
          <option value="OFFICE">Office</option>
          <option value="VAN">Van</option>
        </select>
      </label>
      {type === "VAN" && (
        <>
          <label className={field}>
            Driver
            <select name="staffId" defaultValue={location?.staffId ?? ""} className={sel}>
              <option value="">—</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className={field}>
            Team
            <select name="teamId" defaultValue={location?.teamId ?? ""} className={sel}>
              <option value="">—</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label className="flex min-h-11 items-center gap-2 text-[15px]">
        <input
          type="checkbox"
          name="active"
          defaultChecked={location?.active ?? true}
          className="size-5 accent-green"
        />{" "}
        Active
      </label>
    </FormDialog>
  );
}
