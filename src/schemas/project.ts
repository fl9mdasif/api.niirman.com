// Shared API contract: update the corresponding web repository schema when this shape changes.
import { z } from "zod";
import { imageSchema } from "./common";

export const projectStatuses = ["completed", "ongoing", "upcoming"] as const;
export const projectStatusSchema = z.enum(projectStatuses);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

export const projectTypes = ["residential", "commercial", "religious", "interior"] as const;
export const projectTypeSchema = z.enum(projectTypes);
export type ProjectType = z.infer<typeof projectTypeSchema>;

/** A completed, ongoing or upcoming project (agent.md §6.5, ProjectCard). */
export const projectSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  location: z.string().min(1),
  status: projectStatusSchema,
  type: projectTypeSchema,
  /** Land size in katha. */
  landKatha: z.number().positive().nullable(),
  floors: z.number().int().positive().nullable(),
  image: imageSchema,
  featured: z.boolean(),
  /** Rich-text (HTML) write-up, for the homepage card and the project's own page. */
  description: z.string().min(1),
  /** Extra photos beyond `image`, for the project's own page. */
  gallery: z.array(imageSchema).default([]),
  /** How `image` is cropped, chosen at upload time. Picks the detail page's layout. */
  imageAspect: z.enum(["16:9", "9:16"]).default("16:9"),
});
export type Project = z.infer<typeof projectSchema>;
