export type Post = {
  slug: string;
  title: string;
  description: string;
  /** ISO date (YYYY-MM-DD) */
  date: string;
  tags: string[];
  visibility: "public" | "private";
  minutes: number;
  /** Present when the post is also a project write-up. */
  project?: { repo?: string; live?: string; stack: string[] };
};
