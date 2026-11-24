"use server";

/**
 * Marketing & website actions: permission gate, then services/marketing/* (zod + audit there).
 * Public pages are revalidated by the services; these only refresh the admin views.
 */
import { revalidatePath } from "next/cache";

import { requirePermission } from "@/server/auth/current-user";
import {
  deleteContent,
  saveCity,
  savePage,
  savePost,
  type CityInput,
  type PageInput,
  type PostInput,
} from "@/server/services/marketing/cms";
import {
  deleteFaq,
  deleteRedirect,
  deleteTeamBio,
  reorderFaqs,
  reorderTeam,
  saveFaq,
  saveRedirect,
  saveServicePage,
  saveTeamBio,
  type FaqInput,
  type ServicePageInput,
  type TeamInput,
} from "@/server/services/marketing/cms-extras";
import {
  deleteMedia,
  listMedia,
  updateMediaAlt,
  uploadMedia,
} from "@/server/services/marketing/media";
import {
  importGoogleReviews,
  moderateReview,
  type ModerateAction,
} from "@/server/services/marketing/reviews";
import { deletePromo, savePromo, type PromoInput } from "@/server/services/marketing/promos";
import { uuidArg as uuid } from "@/lib/validation/args";
import { optionalTextArg, textArg, uuidList } from "@/lib/validation/args";
import { z } from "zod";

const mediaUpload = z.object({
  file: z.instanceof(File).refine((f) => f.size > 0 && f.size <= 5 * 1024 * 1024),
  alt: z.string().max(300),
});

const editor = () => requirePermission("cms.edit");
const done = <R extends { ok: boolean }>(r: R, path = "/admin/marketing") => {
  if (r.ok) revalidatePath(path, "layout");
  return r;
};

export async function savePageAction(input: PageInput) {
  return done(await savePage(await editor(), input));
}
export async function savePostAction(input: PostInput) {
  return done(await savePost(await editor(), input));
}
export async function saveCityAction(input: CityInput) {
  return done(await saveCity(await editor(), input));
}
export async function deleteContentAction(kind: "page" | "post" | "city", id: string) {
  if (!["page", "post", "city"].includes(kind))
    return { ok: false as const, error: "Unknown content type." };
  return done(await deleteContent(await editor(), kind, uuid(id)));
}
export async function saveServicePageAction(input: ServicePageInput) {
  return done(await saveServicePage(await editor(), input));
}
export async function saveFaqAction(input: FaqInput) {
  return done(await saveFaq(await editor(), input));
}
export async function reorderFaqsAction(category: string, ids: string[]) {
  return done(await reorderFaqs(await editor(), textArg(category, 60), uuidList(ids)));
}
export async function deleteFaqAction(id: string) {
  return done(await deleteFaq(await editor(), uuid(id)));
}
export async function saveTeamBioAction(input: TeamInput) {
  return done(await saveTeamBio(await editor(), input));
}
export async function reorderTeamAction(ids: string[]) {
  return done(await reorderTeam(await editor(), uuidList(ids)));
}
export async function deleteTeamBioAction(id: string) {
  return done(await deleteTeamBio(await editor(), uuid(id)));
}

export async function uploadMediaAction(fd: FormData) {
  const user = await editor();
  const parsed = mediaUpload.safeParse({ file: fd.get("file"), alt: fd.get("alt") ?? "" });
  if (!parsed.success) return { ok: false as const, error: "Choose an image (up to 5 MB)." };
  const { file, alt } = parsed.data;
  const r = await uploadMedia(
    user,
    { name: file.name, size: file.size, bytes: new Uint8Array(await file.arrayBuffer()) },
    alt,
  );
  return done(r);
}
export async function updateMediaAltAction(id: string, alt: string) {
  return done(await updateMediaAlt(await editor(), uuid(id), String(alt ?? "")));
}
export async function deleteMediaAction(id: string) {
  return done(await deleteMedia(await editor(), uuid(id)));
}

export async function saveRedirectAction(input: {
  id?: string;
  from: string;
  to: string;
  permanent: boolean;
  note?: string;
}) {
  return done(
    await saveRedirect(await editor(), {
      id: uuid(input.id) || undefined,
      from: String(input.from ?? ""),
      to: String(input.to ?? ""),
      permanent: input.permanent !== false,
      note: input.note,
    }),
  );
}
export async function deleteRedirectAction(id: string) {
  return done(await deleteRedirect(await editor(), uuid(id)));
}

export async function moderateReviewAction(id: string, action: ModerateAction) {
  if (!["approve", "hide", "pending", "feature", "unfeature"].includes(action))
    return { ok: false as const, error: "Unknown action." };
  return done(await moderateReview(await editor(), uuid(id), action));
}
export async function importGoogleReviewsAction() {
  return done(await importGoogleReviews(await editor()));
}

export async function savePromoAction(input: PromoInput) {
  return done(await savePromo(await editor(), input));
}
export async function deletePromoAction(id: string) {
  return done(await deletePromo(await editor(), uuid(id)));
}

export async function listMediaAction(q?: string) {
  await requirePermission("cms.view");
  return (await listMedia(optionalTextArg(q, 60))).map((m) => ({
    id: m.id,
    src: `/media/${m.id}`,
    alt: m.alt,
    width: m.width,
    height: m.height,
    filename: m.filename,
  }));
}
