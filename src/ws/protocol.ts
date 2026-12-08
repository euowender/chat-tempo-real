import { z } from "zod";
import { ALLOWED_EMOJIS } from "../domain/validation";

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("join"), roomId: z.number().int().positive() }),
  z.object({ type: z.literal("leave"), roomId: z.number().int().positive() }),
  z.object({ type: z.literal("message"), roomId: z.number().int().positive(), content: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal("typing"), roomId: z.number().int().positive() }),
  z.object({ type: z.literal("reaction"), roomId: z.number().int().positive(), messageId: z.number().int().positive(), emoji: z.enum(ALLOWED_EMOJIS) }),
  z.object({ type: z.literal("read"), roomId: z.number().int().positive(), messageId: z.number().int().positive() }),
  z.object({ type: z.literal("ping") }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;
