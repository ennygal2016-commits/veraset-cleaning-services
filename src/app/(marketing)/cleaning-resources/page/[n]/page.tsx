import {
  BlogListing,
  blogListingMetadata,
  blogStaticParams,
} from "@/components/marketing/blog-listing";

export const revalidate = 3600;

export async function generateStaticParams() {
  const { allPages } = await blogStaticParams();
  return allPages.filter((n) => n > 1).map((n) => ({ n: String(n) }));
}

type Props = { params: Promise<{ n: string }> };

export async function generateMetadata({ params }: Props) {
  return blogListingMetadata(undefined, Number((await params).n) || 1);
}

export default async function BlogPage({ params }: Props) {
  return <BlogListing page={Number((await params).n) || 1} />;
}
