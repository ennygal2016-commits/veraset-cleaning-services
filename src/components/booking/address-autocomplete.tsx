"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

/**
 * Street-address input with Google Places (New) suggestions: an ARIA combobox over
 * AutocompleteSuggestion.fetchAutocompleteSuggestions. Without NEXT_PUBLIC_GOOGLE_MAPS_API_KEY it
 * is a plain text input. Selecting a suggestion fills line 1, unit, city and reports the postal code.
 */
export type PickedAddress = { line1: string; line2?: string; city?: string; postalCode?: string };

type Prediction = {
  text: { toString(): string };
  mainText?: { toString(): string } | null;
  secondaryText?: { toString(): string } | null;
  toPlace(): Place;
};
type Place = {
  fetchFields(o: { fields: string[] }): Promise<unknown>;
  addressComponents?: { longText: string | null; shortText: string | null; types: string[] }[];
};
type PlacesLib = {
  AutocompleteSessionToken: new () => object;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions(
      r: Record<string, unknown>,
    ): Promise<{ suggestions: { placePrediction: Prediction | null }[] }>;
  };
};
type MapsWindow = Window & {
  google?: { maps?: { importLibrary?: (n: string) => Promise<unknown> } };
  __bnPlacesReady?: () => void;
};

let placesPromise: Promise<PlacesLib> | null = null;
function loadPlaces(key: string): Promise<PlacesLib> {
  const w = window as MapsWindow;
  placesPromise ??= new Promise<void>((resolve, reject) => {
    if (w.google?.maps?.importLibrary) return resolve();
    w.__bnPlacesReady = () => resolve();
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&v=weekly&callback=__bnPlacesReady`;
    s.async = true;
    s.onerror = () => reject(new Error("Google Maps failed to load"));
    document.head.append(s);
  }).then(() => w.google!.maps!.importLibrary!("places") as Promise<PlacesLib>);
  return placesPromise;
}

type Props = React.ComponentProps<"input"> & { onPick: (a: PickedAddress) => void };

export const AddressAutocomplete = React.forwardRef<HTMLInputElement, Props>(
  function AddressAutocomplete({ onPick, onChange, className, ...props }, ref) {
    const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    const listId = React.useId();
    const [items, setItems] = React.useState<Prediction[]>([]);
    const [active, setActive] = React.useState(-1);
    const token = React.useRef<object | null>(null);
    const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
    const open = items.length > 0;

    if (!key)
      return (
        <Input
          ref={ref}
          onChange={onChange}
          className={className}
          autoComplete="address-line1"
          {...props}
        />
      );

    const search = (input: string) => {
      clearTimeout(timer.current);
      if (input.trim().length < 3) return setItems([]);
      timer.current = setTimeout(async () => {
        try {
          const lib = await loadPlaces(key);
          token.current ??= new lib.AutocompleteSessionToken();
          const { suggestions } = await lib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input,
            sessionToken: token.current,
            includedRegionCodes: ["ca"],
            locationBias: { center: { lat: 43.6532, lng: -79.3832 }, radius: 50_000 },
          });
          setItems(
            suggestions
              .map((s) => s.placePrediction)
              .filter((p): p is Prediction => !!p)
              .slice(0, 5),
          );
          setActive(-1);
        } catch {
          setItems([]); // fall back to typing the address
        }
      }, 200);
    };

    const pick = async (p: Prediction) => {
      setItems([]);
      try {
        const place = p.toPlace();
        await place.fetchFields({ fields: ["addressComponents"] });
        token.current = null; // a session ends with a details request
        const get = (type: string, short = false) => {
          const c = place.addressComponents?.find((x) => x.types.includes(type));
          return (short ? c?.shortText : c?.longText) ?? undefined;
        };
        const street = [get("street_number"), get("route", true)].filter(Boolean).join(" ");
        onPick({
          line1: street || p.mainText?.toString() || p.text.toString(),
          line2: get("subpremise"),
          city: get("locality") ?? get("sublocality") ?? get("postal_town"),
          postalCode: get("postal_code"),
        });
      } catch {
        onPick({ line1: p.mainText?.toString() ?? p.text.toString() });
      }
    };

    return (
      <div className="relative">
        <Input
          ref={ref}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          className={className}
          onChange={(e) => {
            onChange?.(e);
            search(e.target.value);
          }}
          onKeyDown={(e) => {
            if (!open) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => (i + 1) % items.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
            } else if (e.key === "Enter" && active >= 0) {
              e.preventDefault();
              void pick(items[active]!);
            } else if (e.key === "Escape") {
              setItems([]);
            }
          }}
          onBlur={() => setTimeout(() => setItems([]), 150)}
          {...props}
        />
        <ul
          id={listId}
          role="listbox"
          className={cn(
            "absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-input border border-line bg-surface shadow-pop",
            !open && "hidden",
          )}
        >
          {items.map((p, i) => (
            <li
              key={`${p.text.toString()}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                void pick(p);
              }}
              className={cn(
                "flex min-h-11 cursor-pointer flex-col justify-center px-3.5 py-2",
                i === active ? "bg-green-tint" : "hover:bg-ground",
              )}
            >
              <span className="font-medium text-ink">
                {p.mainText?.toString() ?? p.text.toString()}
              </span>
              {p.secondaryText && (
                <span className="text-sm text-ink-muted">{p.secondaryText.toString()}</span>
              )}
            </li>
          ))}
        </ul>
        <p className="sr-only" aria-live="polite">
          {open ? `${items.length} address suggestions. Use up and down arrows to choose.` : ""}
        </p>
      </div>
    );
  },
);
