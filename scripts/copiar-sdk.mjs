/** Copia el SDK de Supabase a public/vendor para no depender de otro dominio. */
import { cp, mkdir } from "node:fs/promises";

await mkdir("public/vendor", { recursive: true });
await cp("node_modules/@supabase/supabase-js/dist/umd/supabase.js", "public/vendor/supabase.js");
