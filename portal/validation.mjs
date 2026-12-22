import { z } from "zod";
// Disable schema code generation before the first schema under the staff CSP.
if (import.meta.env.MODE === "staff") z.config({ jitless: true });
