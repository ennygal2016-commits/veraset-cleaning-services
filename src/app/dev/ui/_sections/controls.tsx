"use client";

import * as React from "react";
import { ArrowRight, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

import { Demo, Section } from "./section";

const variants = ["primary", "secondary", "ghost", "destructive", "sun", "link"] as const;
const sizes = ["sm", "md", "lg"] as const;

export function ControlsDemo() {
  const [frequency, setFrequency] = React.useState("bi-weekly");
  const [autopay, setAutopay] = React.useState(true);

  return (
    <Section id="buttons" title="Buttons & controls">
      <Demo title="Button variants (md)">
        {variants.map((v) => (
          <Button key={v} variant={v}>
            {v === "link" ? "Change" : v[0]!.toUpperCase() + v.slice(1)}
          </Button>
        ))}
        <div className="rounded-xl bg-ink p-3">
          <Button variant="outline-on-ink">Outline on ink</Button>
        </div>
      </Demo>
      <Demo title="Sizes — sm 44px · md 48px · lg 52px">
        {sizes.map((s) => (
          <Button key={s} size={s}>
            Book now
          </Button>
        ))}
        {sizes.map((s) => (
          <Button key={`sec-${s}`} size={s} variant="secondary">
            Sign in
          </Button>
        ))}
      </Demo>
      <Demo title="With icons, icon-only, disabled">
        <Button>
          See my price <ArrowRight />
        </Button>
        <Button variant="secondary">
          <Plus /> New booking
        </Button>
        <Button size="icon" aria-label="Add">
          <Plus />
        </Button>
        <Button size="icon" variant="secondary" aria-label="Delete">
          <Trash2 />
        </Button>
        <Button disabled>Disabled</Button>
        <Button variant="secondary" disabled>
          Disabled
        </Button>
      </Demo>

      <div className="grid gap-8 md:grid-cols-2">
        <div className="flex flex-col gap-5">
          <Field id="ui-email" label="Email">
            <Input
              id="ui-email"
              type="email"
              placeholder="priya@example.com"
              autoComplete="email"
            />
          </Field>
          <Field id="ui-postal" label="Postal code" error="We don't serve this area yet.">
            <Input
              id="ui-postal"
              defaultValue="K1A 0B1"
              aria-invalid
              aria-describedby="ui-postal-error"
            />
          </Field>
          <Field id="ui-disabled" label="Disabled">
            <Input id="ui-disabled" disabled defaultValue="Read only" />
          </Field>
          <Field id="ui-home-type" label="Home type">
            <Select defaultValue="condo">
              <SelectTrigger id="ui-home-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="condo">Condo / apartment</SelectItem>
                <SelectItem value="house">House</SelectItem>
                <SelectItem value="townhouse">Townhouse</SelectItem>
                <SelectItem value="office">Office</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field id="ui-notes" label="Notes for your team">
            <Textarea id="ui-notes" placeholder="Parking, pets, rooms to focus on…" />
          </Field>
        </div>

        <div className="flex flex-col gap-6">
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-2 text-sm font-semibold">Checkbox</legend>
            {["Counters & backsplash", "Inside microwave", "Inside oven (add-on)"].map(
              (item, i) => (
                <div key={item} className="flex min-h-11 items-center gap-3">
                  <Checkbox id={`ui-check-${i}`} defaultChecked={i < 2} />
                  <Label htmlFor={`ui-check-${i}`} className="text-[15px] font-medium">
                    {item}
                  </Label>
                </div>
              ),
            )}
            <div className="flex min-h-11 items-center gap-3">
              <Checkbox id="ui-check-dis" disabled />
              <Label htmlFor="ui-check-dis" className="text-[15px] font-medium">
                Disabled
              </Label>
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Radio — frequency</legend>
            <RadioGroup value={frequency} onValueChange={setFrequency}>
              {["One-time", "Weekly", "Bi-weekly", "Monthly"].map((f) => {
                const value = f.toLowerCase();
                return (
                  <div key={f} className="flex min-h-11 items-center gap-3">
                    <RadioGroupItem value={value} id={`ui-freq-${value}`} />
                    <Label htmlFor={`ui-freq-${value}`} className="text-[15px] font-medium">
                      {f}
                    </Label>
                  </div>
                );
              })}
            </RadioGroup>
          </fieldset>

          <div className="flex flex-col gap-1">
            <p className="mb-2 text-sm font-semibold">Switch</p>
            <div className="flex min-h-11 items-center gap-3">
              <Switch id="ui-autopay" checked={autopay} onCheckedChange={setAutopay} />
              <Label htmlFor="ui-autopay" className="text-[15px] font-medium">
                Auto-pay invoices {autopay ? "(on)" : "(off)"}
              </Label>
            </div>
            <div className="flex min-h-11 items-center gap-3">
              <Switch id="ui-sms" disabled />
              <Label htmlFor="ui-sms" className="text-[15px] font-medium">
                SMS reminders (disabled)
              </Label>
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-coral">
          {error}
        </p>
      )}
    </div>
  );
}
