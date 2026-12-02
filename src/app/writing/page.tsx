import type { Metadata } from "next";
import { WritingList } from "@/components/writing-list";
import { getPosts } from "@/lib/posts";

export const metadata: Metadata = { title: "Writing" };

export default async function WritingPage() {
  return <WritingList posts={await getPosts()} />;
}
