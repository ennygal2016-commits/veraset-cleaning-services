import { Check } from "lucide-react";

import { Avatar, AvatarFallback, AvatarGroup } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import { Demo, Section } from "./section";

const badgeVariants = [
  "green",
  "solid",
  "sun",
  "sun-tint",
  "coral",
  "blue",
  "neutral",
  "outline",
] as const;

export function SurfacesDemo() {
  return (
    <Section id="surfaces" title="Cards & surfaces">
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <p className="eyebrow text-ink-muted">Next clean</p>
            <CardTitle>Thu, Nov 20</CardTitle>
            <CardDescription>Arrival 9:00–11:00 am · Bi-weekly</CardDescription>
          </CardHeader>
          <CardFooter className="border-t border-line pt-4">
            <AvatarGroup>
              <Avatar size="sm" tone="sun">
                <AvatarFallback>MA</AvatarFallback>
              </Avatar>
              <Avatar size="sm" tone="green">
                <AvatarFallback>JR</AvatarFallback>
              </Avatar>
            </AvatarGroup>
            <span className="text-sm text-ink-2">Maria &amp; Jordan</span>
          </CardFooter>
        </Card>
        <Card variant="admin">
          <CardHeader>
            <CardTitle>Admin card</CardTitle>
            <CardDescription>16px radius for the back office.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-[15px]">
            <p className="flex justify-between">
              <span className="text-ink-2">Revenue (week)</span> <strong>$12,480</strong>
            </p>
            <p className="flex justify-between">
              <span className="text-ink-2">Jobs completed</span> <strong>64</strong>
            </p>
          </CardContent>
        </Card>
        <Card variant="soft">
          <p className="font-display text-5xl font-bold text-green">01</p>
          <CardTitle>Tell us about your space</CardTitle>
          <CardDescription>
            Rooms, size, pets and what matters most. Your price updates as you go.
          </CardDescription>
        </Card>
        <Card variant="sun">
          <CardTitle className="text-2xl">For homes</CardTitle>
          <CardDescription>
            Houses, condos and apartments. Book a one-time deep clean or regular visits.
          </CardDescription>
          <ul className="grid gap-1.5 text-sm text-ink-2">
            {["Regular house cleaning", "Move-in / move-out"].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <Check aria-hidden className="size-4 text-green" /> {t}
              </li>
            ))}
          </ul>
          <CardFooter>
            <Button>Book a home clean</Button>
          </CardFooter>
        </Card>
        <Card variant="ink" className="lg:col-span-2">
          <div className="flex items-center justify-between">
            <p className="eyebrow text-on-ink-muted">Your clean</p>
            <Badge variant="sun">Sample pricing</Badge>
          </div>
          <CardTitle className="text-2xl">Regular clean</CardTitle>
          <CardDescription>2 bed · 1 bath · Bi-weekly</CardDescription>
          <div className="flex items-end justify-between border-t border-ink-line pt-4">
            <span className="font-semibold">Total per visit</span>
            <span className="font-display text-4xl font-bold text-sun">$212</span>
          </div>
          <CardFooter>
            <Button variant="sun">Request a business quote</Button>
            <Button variant="outline-on-ink">Learn more</Button>
          </CardFooter>
        </Card>
      </div>

      <Demo title="Badges">
        {badgeVariants.map((v) => (
          <Badge key={v} variant={v}>
            {v === "solid"
              ? "Most popular"
              : v === "sun-tint"
                ? "Draft"
                : v[0]!.toUpperCase() + v.slice(1)}
          </Badge>
        ))}
      </Demo>

      <Demo title="Avatars — sizes and tones">
        <Avatar size="sm" tone="sun">
          <AvatarFallback>A</AvatarFallback>
        </Avatar>
        <Avatar tone="green">
          <AvatarFallback>D</AvatarFallback>
        </Avatar>
        <Avatar size="lg" tone="blue">
          <AvatarFallback>S</AvatarFallback>
        </Avatar>
        <Avatar size="xl" tone="neutral">
          <AvatarFallback>PK</AvatarFallback>
        </Avatar>
        <Avatar size="lg" tone="ink">
          <AvatarFallback>BN</AvatarFallback>
        </Avatar>
      </Demo>

      <Demo title="Skeleton" className="w-full max-w-md flex-col items-stretch">
        <div className="flex items-center gap-3" role="status" aria-label="Loading">
          <Skeleton className="size-12 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </div>
        <Skeleton className="h-28 w-full rounded-card" />
      </Demo>
    </Section>
  );
}
