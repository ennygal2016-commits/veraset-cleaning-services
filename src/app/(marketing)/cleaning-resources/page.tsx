import { BlogListing, blogListingMetadata } from "@/components/marketing/blog-listing";

export const revalidate = 3600;

export const generateMetadata = () => blogListingMetadata();

export default function BlogIndex() {
  return <BlogListing />;
}
