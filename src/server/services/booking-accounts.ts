/**
 * Find-or-create the client side of an online booking: User (role CLIENT, magic-link sign-in),
 * Client + primary Contact, and the Property with encrypted access details.
 *
 * The wizard is unauthenticated, so an existing account is never overwritten: we attach the booking,
 * reuse a matching property, and only fill access fields that are empty (no one can replace a
 * stranger's alarm code by booking with their email address).
 */
import "server-only";

import type { Prisma, PropertyType, SizeBand } from "@prisma/client";

import { encryptOptional } from "@/server/crypto";

import type { BookingDetailsParsed } from "./booking-types";

type Tx = Prisma.TransactionClient;

export async function findOrCreateClient(tx: Tx, d: BookingDetailsParsed, postalCode: string) {
  const email = d.email.toLowerCase();
  const name = `${d.firstName} ${d.lastName}`.trim();
  const clientRole = await tx.role.findUnique({ where: { key: "CLIENT" }, select: { id: true } });

  let user = await tx.user.findUnique({ where: { email }, include: { contact: true } });
  const isNewUser = !user;
  if (!user) {
    user = await tx.user.create({
      data: {
        email,
        name,
        phone: d.phone,
        status: "ACTIVE",
        ...(clientRole ? { roles: { create: { roleId: clientRole.id } } } : {}),
      },
      include: { contact: true },
    });
  } else if (clientRole) {
    await tx.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: clientRole.id } },
      create: { userId: user.id, roleId: clientRole.id },
      update: {},
    });
  }

  if (user.contact && !user.contact.deletedAt) {
    return {
      userId: user.id,
      clientId: user.contact.clientId,
      contactId: user.contact.id,
      isNewUser,
      isNewClient: false,
    };
  }
  // A client record may exist (e.g. created by the office) without a portal login yet.
  const existing = await tx.client.findFirst({
    where: { email, deletedAt: null },
    include: { contacts: { where: { deletedAt: null } } },
  });
  if (existing) {
    const contact =
      existing.contacts.find((c) => c.email?.toLowerCase() === email && !c.userId) ??
      (await tx.contact.create({
        data: {
          clientId: existing.id,
          firstName: d.firstName,
          lastName: d.lastName,
          email,
          phone: d.phone,
          notifySms: d.smsOptIn,
        },
      }));
    await tx.contact.update({ where: { id: contact.id }, data: { userId: user.id } });
    return {
      userId: user.id,
      clientId: existing.id,
      contactId: contact.id,
      isNewUser,
      isNewClient: false,
    };
  }

  const client = await tx.client.create({
    data: {
      type: "RESIDENTIAL",
      displayName: name,
      email,
      phone: d.phone,
      billingLine1: d.line1,
      billingLine2: d.line2 ?? null,
      billingCity: d.city,
      billingPostalCode: postalCode,
      tags: ["online-booking"],
      contacts: {
        create: {
          firstName: d.firstName,
          lastName: d.lastName,
          email,
          phone: d.phone,
          isPrimary: true,
          isBilling: true,
          notifySms: d.smsOptIn,
          userId: user.id,
        },
      },
    },
    include: { contacts: true },
  });
  return {
    userId: user.id,
    clientId: client.id,
    contactId: client.contacts[0]!.id,
    isNewUser,
    isNewClient: true,
  };
}

export async function findOrCreateProperty(
  tx: Tx,
  args: {
    clientId: string;
    details: BookingDetailsParsed;
    postalCode: string;
    zone: { id: string; cityId: string };
    home: {
      type: PropertyType;
      sizeBand: SizeBand;
      bedrooms: number;
      bathrooms: number;
      hasPets: boolean;
    };
  },
) {
  const { details: d, postalCode, zone, home } = args;
  const encrypted = {
    accessCodeEnc: encryptOptional(d.accessCode, "Property.accessCode"),
    alarmCodeEnc: encryptOptional(d.alarmCode, "Property.alarmCode"),
    accessNotesEnc: encryptOptional(d.accessNotes, "Property.accessNotes"),
  };
  const match = await tx.property.findFirst({
    where: {
      clientId: args.clientId,
      postalCode,
      line1: { equals: d.line1, mode: "insensitive" },
      deletedAt: null,
    },
  });
  if (match) {
    const fill = Object.fromEntries(
      Object.entries(encrypted).filter(([k, v]) => v && !match[k as keyof typeof encrypted]),
    ) as Partial<typeof encrypted>;
    if (Object.keys(fill).length) await tx.property.update({ where: { id: match.id }, data: fill });
    return { propertyId: match.id, isNew: false };
  }
  const property = await tx.property.create({
    data: {
      clientId: args.clientId,
      label: "Home",
      line1: d.line1,
      line2: d.line2 ?? null,
      city: d.city,
      postalCode,
      fsa: postalCode.slice(0, 3),
      zoneId: zone.id,
      cityId: zone.cityId,
      type: home.type,
      sizeBand: home.sizeBand,
      bedrooms: home.bedrooms,
      bathrooms: home.bathrooms,
      hasPets: home.hasPets,
      entryMethod: d.entryMethod,
      ...encrypted,
    },
  });
  return { propertyId: property.id, isNew: true };
}
