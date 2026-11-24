"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { FormDialog } from "@/components/admin/support/ticket-actions";
import { Button } from "@/components/ui/button";
import { saveEquipmentAction } from "@/server/actions/inventory";

import { nativeSelectClass as sel } from "../leads/native-select";

type Opt = { id: string; name: string };
export type EquipmentValues = {
  id?: string;
  serialNumber: string;
  name: string;
  type: string;
  status: string;
  holderStaffId: string;
  locationId: string;
  purchasedOn: string;
  cost: string;
  notes: string;
};
const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
const STATUSES = [
  ["AVAILABLE", "Available"],
  ["ISSUED", "Issued to a cleaner"],
  ["IN_REPAIR", "In repair"],
  ["RETIRED", "Retired"],
];

/** Add or edit equipment; optionally log a maintenance entry at the same time. */
export function EquipmentDialog({
  values,
  staff,
  locations,
}: {
  values?: EquipmentValues;
  staff: Opt[];
  locations: Opt[];
}) {
  const v = values ?? {
    serialNumber: "",
    name: "",
    type: "",
    status: "AVAILABLE",
    holderStaffId: "",
    locationId: locations[0]?.id ?? "",
    purchasedOn: "",
    cost: "",
    notes: "",
  };
  const [status, setStatus] = React.useState(v.status);
  return (
    <FormDialog
      trigger={
        values ? (
          <Button size="sm" variant="ghost">
            Edit{values.name ? <span className="sr-only"> {values.name}</span> : null}
          </Button>
        ) : (
          <Button size="sm">
            <Plus aria-hidden /> Add equipment
          </Button>
        )
      }
      title={values ? `Edit ${values.name}` : "Add equipment"}
      description="Serial number, status and who has it. Add a maintenance note to log a service or repair."
      submitLabel="Save"
      submit={(fd) => {
        const s = (k: string) => String(fd.get(k) ?? "");
        return saveEquipmentAction({
          id: values?.id,
          serialNumber: s("serialNumber"),
          name: s("name"),
          type: s("type"),
          status: s("status") as "AVAILABLE",
          holderStaffId: s("holderStaffId"),
          locationId: s("locationId"),
          purchasedOn: s("purchasedOn"),
          cost: s("cost"),
          notes: s("notes"),
          maintenanceNote: s("maintenanceNote"),
          maintenanceCost: s("maintenanceCost"),
        });
      }}
    >
      <label className={field}>
        Name
        <input name="name" required defaultValue={v.name} maxLength={120} className={sel} />
      </label>
      <label className={field}>
        Type
        <input
          name="type"
          required
          defaultValue={v.type}
          maxLength={60}
          placeholder="Vacuum"
          className={sel}
        />
      </label>
      <label className={field}>
        Serial number
        <input
          name="serialNumber"
          required
          defaultValue={v.serialNumber}
          maxLength={60}
          className={sel}
        />
      </label>
      <label className={field}>
        Status
        <select
          name="status"
          className={sel}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {STATUSES.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      {status === "ISSUED" ? (
        <label className={field}>
          Cleaner
          <select name="holderStaffId" required defaultValue={v.holderStaffId} className={sel}>
            <option value="">Choose…</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label className={field}>
          Location
          <select name="locationId" defaultValue={v.locationId} className={sel}>
            <option value="">—</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={field}>
        Purchased on
        <input type="date" name="purchasedOn" defaultValue={v.purchasedOn} className={sel} />
      </label>
      <label className={field}>
        Cost (CAD)
        <input name="cost" inputMode="decimal" defaultValue={v.cost} className={sel} />
      </label>
      <label className={field}>
        Notes
        <input name="notes" defaultValue={v.notes} maxLength={1000} className={sel} />
      </label>
      <fieldset className="flex flex-col gap-2 rounded-xl border border-line p-3">
        <legend className="px-1 text-sm font-semibold text-ink">Maintenance (optional)</legend>
        <label className={field}>
          What was done
          <input
            name="maintenanceNote"
            maxLength={300}
            placeholder="New filter, belt replaced"
            className={sel}
          />
        </label>
        <label className={field}>
          Cost (CAD)
          <input name="maintenanceCost" inputMode="decimal" className={sel} />
        </label>
      </fieldset>
    </FormDialog>
  );
}
