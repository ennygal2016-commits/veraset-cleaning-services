/** Starter blog posts — clearly marked placeholders for the team to replace or edit. */
import type { Prisma, PrismaClient } from "@prisma/client";

import type { BlockInput as Block } from "../../src/lib/content/blocks";

const note: Block = {
  type: "callout",
  tone: "sun",
  title: "Placeholder article",
  text: "[Placeholder] Starter content for layout and SEO testing. Edit or replace before launch.",
};
const p = (text: string): Block => ({ type: "paragraph", text });
const h = (text: string): Block => ({ type: "heading", level: 2, text });

const POSTS: {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  tags: string[];
  author: string;
  daysAgo: number;
  body: Block[];
}[] = [
  {
    slug: "kitchen-reset-in-20-minutes",
    title: "A 20-minute kitchen reset between cleans",
    category: "Kitchen",
    tags: ["kitchen", "routine"],
    author: "Maria Santos",
    daysAgo: 4,
    excerpt:
      "A short routine that keeps counters, sink and stovetop under control until your next visit.",
    body: [
      note,
      p("Work top to bottom and left to right so you never re-dirty a clean surface."),
      h("The routine"),
      {
        type: "list",
        ordered: true,
        items: [
          "Clear and wipe counters",
          "Degrease the stovetop while it's cool",
          "Scrub the sink last, then dry the faucet",
          "Sweep toward the door",
        ],
      },
      p("Ten minutes a day beats an hour on Saturday."),
    ],
  },
  {
    slug: "bathroom-grout-without-harsh-chemicals",
    title: "Cleaner grout without harsh chemicals",
    category: "Bathrooms",
    tags: ["bathroom", "grout"],
    author: "Jordan Reid",
    daysAgo: 11,
    excerpt: "How to lift grime from grout lines safely, and when to call for a deep clean.",
    body: [
      note,
      p(
        "Grout is porous, so it holds onto soap scum and moisture. A soft brush and a paste of baking soda and water handle most weekly build-up.",
      ),
      h("When to book a deep clean"),
      p(
        "If lines stay dark after scrubbing, the stain is set in. Our deep clean includes grout spot-scrubbing and descaling.",
      ),
    ],
  },
  {
    slug: "move-out-cleaning-checklist",
    title: "The move-out cleaning checklist landlords actually check",
    category: "Moving",
    tags: ["moving", "checklist"],
    author: "Maria Santos",
    daysAgo: 19,
    excerpt: "Inside appliances, baseboards and the spots inspectors look at first.",
    body: [
      note,
      p("Most deposit disputes come down to a few areas. Start with them."),
      {
        type: "list",
        items: [
          "Inside the oven and fridge",
          "Baseboards and door frames",
          "Bathroom grout and fixtures",
          "Window sills and tracks",
          "Closet shelves",
        ],
      },
      p("Take dated photos when you're done — or let us send you a photo report."),
    ],
  },
  {
    slug: "how-often-should-you-clean-your-office",
    title: "How often should your office be cleaned?",
    category: "Office",
    tags: ["office", "commercial"],
    author: "Jordan Reid",
    daysAgo: 26,
    excerpt: "Daily, weekly or somewhere in between: a simple way to choose.",
    body: [
      note,
      p("Foot traffic and shared kitchens drive the schedule more than floor area does."),
      h("A simple rule of thumb"),
      {
        type: "list",
        items: [
          "Shared kitchens and washrooms: daily or every other day",
          "Desks and meeting rooms: weekly",
          "Glass and detailing: monthly",
        ],
      },
    ],
  },
  {
    slug: "spring-cleaning-plan",
    title: "A weekend spring-cleaning plan",
    category: "Seasonal",
    tags: ["seasonal", "deep-clean"],
    author: "Maria Santos",
    daysAgo: 34,
    excerpt: "Split the big jobs across two days so nothing gets skipped.",
    body: [
      note,
      h("Saturday"),
      p("Declutter, wash windows inside, and pull furniture out to vacuum underneath."),
      h("Sunday"),
      p("Kitchen cabinets, appliances, then floors throughout."),
    ],
  },
  {
    slug: "pet-hair-tips",
    title: "Living with pets: keeping hair under control",
    category: "Home care",
    tags: ["pets"],
    author: "Grace Kim",
    daysAgo: 41,
    excerpt: "Tools and habits that keep fur off floors and furniture.",
    body: [
      note,
      p(
        "A damp rubber glove lifts hair from upholstery faster than most attachments. Vacuum high-traffic areas twice a week during shedding season.",
      ),
    ],
  },
  {
    slug: "airbnb-turnover-checklist",
    title: "An Airbnb turnover checklist guests notice",
    category: "Short-term rentals",
    tags: ["airbnb", "checklist"],
    author: "Diego Alvarez",
    daysAgo: 48,
    excerpt: "The small details that turn a clean unit into a five-star stay.",
    body: [
      note,
      {
        type: "list",
        items: [
          "Fresh linens and folded towels",
          "Restocked toiletries and coffee",
          "Hair-free bathroom surfaces",
          "Remote controls wiped and placed",
          "Final walkthrough photo set",
        ],
      },
    ],
  },
];

export async function seedBlog(db: PrismaClient) {
  for (const post of POSTS) {
    const published = new Date(Date.now() - post.daysAgo * 86_400_000);
    await db.blogPost.create({
      data: {
        slug: post.slug,
        title: post.title,
        excerpt: post.excerpt,
        category: post.category,
        tags: post.tags,
        authorName: post.author,
        body: post.body as Prisma.InputJsonValue,
        status: "PUBLISHED",
        publishedAt: published,
        seoDescription: post.excerpt,
      },
    });
  }
  return POSTS.length;
}
