// Caminhos e .env compartilhados pelos scripts do app.
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export const DATA = here("../data/"), TEMP = here("../../temp/"); // DATA: bancos do app; TEMP: listas manuais de links
process.loadEnvFile(here("../../.env"));
