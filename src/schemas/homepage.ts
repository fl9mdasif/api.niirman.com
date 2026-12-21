// Shared API contract: update the corresponding API repository schema when this shape changes.
import { z } from "zod";

export const textVerticals = ["top", "middle", "bottom"] as const;
export const textHorizontals = ["left", "center", "right"] as const;
export const HERO_SLIDE_LIMIT = 5;
export const HOME_STAT_LIMIT = 4;

/** One picture of the homepage slider, with where its text sits on it. */
export const heroSlideSchema = z.object({
  imageSrc: z.string().min(1),
  imageAlt: z.string(),
  title: z.string(),
  description: z.string(),
  vertical: z.enum(textVerticals),
  horizontal: z.enum(textHorizontals),
});
export type HeroSlide = z.infer<typeof heroSlideSchema>;

export const homeStatSchema = z.object({
  value: z.number().int().nonnegative(),
  suffix: z.string(),
  label: z.string().min(1),
});
export type HomeStat = z.infer<typeof homeStatSchema>;

export const homepageSchema = z.object({
  slides: z.array(heroSlideSchema),
  stats: z.array(homeStatSchema),
});
export type Homepage = z.infer<typeof homepageSchema>;
