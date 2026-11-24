import {
  BlogListing,
  blogListingMetadata,
  blogStaticParams,
} from "@/components/marketing/blog-listing";

export const revalidate = 3600;

export async function generateStaticParams() {
  const { categories } = await blogStaticParams();
  return categories.map((c) => ({ category: c.category }));
}

type Props = { params: Promise<{ category: string }> };

export async function generateMetadata({ params }: Props) {
  return blogListingMetadata((await params).category);
}

export default async function BlogCategory({ params }: Props) {
  return <BlogListing category={(await params).category} />;
}
