import {
  BlogListing,
  blogListingMetadata,
  blogStaticParams,
} from "@/components/marketing/blog-listing";

export const revalidate = 3600;

export async function generateStaticParams() {
  const { categories } = await blogStaticParams();
  return categories.flatMap((c) =>
    Array.from({ length: c.pages - 1 }, (_, i) => ({ category: c.category, n: String(i + 2) })),
  );
}

type Props = { params: Promise<{ category: string; n: string }> };

export async function generateMetadata({ params }: Props) {
  const { category, n } = await params;
  return blogListingMetadata(category, Number(n) || 1);
}

export default async function BlogCategoryPage({ params }: Props) {
  const { category, n } = await params;
  return <BlogListing category={category} page={Number(n) || 1} />;
}
