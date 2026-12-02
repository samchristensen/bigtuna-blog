export type Project = { repo?: string; live?: string; stack: string[]; /** A `/media/...` URL. */ cover?: string };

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
  project?: Project;
};

/** The parts of a series that one viewer may read, in order. `index` is the current post's place in `parts`. */
export type SeriesNav = { title: string; slug: string; parts: { slug: string; title: string }[]; index: number };
