import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";

const BUCKET_NAME = "admin-private";

function getSupabaseUrl(): string {
  return (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
}

function getSupabaseServiceKey(): string {
  return (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}

function hasSupabaseConfig(): boolean {
  const url = getSupabaseUrl();
  const key = getSupabaseServiceKey();
  return Boolean(url && url.startsWith("http") && key && key !== "dummy_key");
}

let cachedClient: SupabaseClient | null = null;
let cachedClientKey = "";

export function getSupabaseAdmin(): SupabaseClient {
  const url = getSupabaseUrl() || "https://dummy.supabase.co";
  const key =
    getSupabaseServiceKey() ||
    (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim() ||
    "dummy_key";
  const sig = `${url}|${key}`;
  if (!cachedClient || cachedClientKey !== sig) {
    cachedClient = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    cachedClientKey = sig;
  }
  return cachedClient;
}

export const supabaseAdmin = getSupabaseAdmin();

async function ensureBucket(): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseAdmin();
  try {
    const { data: existing, error: getErr } = await client.storage.getBucket(BUCKET_NAME);
    if (existing && !getErr) {
      return { ok: true };
    }
    const { error: createErr } = await client.storage.createBucket(BUCKET_NAME, {
      public: false,
    });
    if (createErr) {
      const msg = String(createErr.message || "");
      if (/already exists|duplicate/i.test(msg)) {
        return { ok: true };
      }
      console.error("[FestivoStorage] createBucket failed:", createErr);
      return { ok: false, error: `Bucket '${BUCKET_NAME}': ${msg}` };
    }
    return { ok: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[FestivoStorage] ensureBucket exception:", err);
    return { ok: false, error: msg };
  }
}

export async function saveFestivoJsonItem<T extends Record<string, unknown>>(
  fileKey: "festivo_leads.json" | "festivo_scans.json",
  newItem: T
): Promise<{ savedToSupabase: boolean; supabaseError?: string }> {
  let savedToSupabase = false;
  let supabaseError: string | undefined;

  // 1. Zápis do Supabase Storage bucketu (admin-private) cez HTTPS
  if (hasSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const bucketRes = await ensureBucket();
      if (!bucketRes.ok) {
        supabaseError = bucketRes.error;
      }

      let currentList: T[] = [];
      const { data: signed } = await client.storage
        .from(BUCKET_NAME)
        .createSignedUrl(fileKey, 60);
      if (signed?.signedUrl) {
        const res = await fetch(`${signed.signedUrl}&cb=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          currentList = JSON.parse(await res.text());
        }
      }

      currentList.unshift(newItem);

      const { error: uploadErr } = await client.storage
        .from(BUCKET_NAME)
        .upload(fileKey, new Uint8Array(Buffer.from(JSON.stringify(currentList, null, 2), "utf8")), {
          contentType: "application/json",
          cacheControl: "0",
          upsert: true,
        });

      if (!uploadErr) {
        savedToSupabase = true;
        supabaseError = undefined;
      } else {
        supabaseError = uploadErr.message;
        console.error("[FestivoStorage] saveFestivoJsonItem upload error:", uploadErr);
      }
    } catch (err: unknown) {
      supabaseError = err instanceof Error ? err.message : String(err);
      console.error("[FestivoStorage] saveFestivoJsonItem error:", err);
    }
  }

  // 2. Zápis do lokálneho súboru v data/ (len pre lokálny vývoj)
  if (!process.env.VERCEL) {
    try {
      const dataDir = path.join(process.cwd(), "data");
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const localPath = path.join(dataDir, fileKey);
      const existingLocal: T[] = fs.existsSync(localPath)
        ? JSON.parse(fs.readFileSync(localPath, "utf8"))
        : [];
      existingLocal.unshift(newItem);
      fs.writeFileSync(localPath, JSON.stringify(existingLocal, null, 2), "utf8");
    } catch (fsErr) {
      console.warn("Local storage warning:", fsErr);
    }
  }

  return { savedToSupabase, supabaseError };
}

export async function loadFestivoJsonList<T>(
  fileKey: "festivo_leads.json" | "festivo_scans.json"
): Promise<{ items: T[]; source: string }> {
  if (hasSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const { data: signed } = await client.storage
        .from(BUCKET_NAME)
        .createSignedUrl(fileKey, 60);
      if (signed?.signedUrl) {
        const res = await fetch(`${signed.signedUrl}&cb=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          return { items: JSON.parse(await res.text()) as T[], source: "supabase-cloud" };
        }
      }
    } catch {
      // fallback na lokálny súbor
    }
  }

  try {
    const localPath = path.join(process.cwd(), "data", fileKey);
    if (fs.existsSync(localPath)) {
      return {
        items: JSON.parse(fs.readFileSync(localPath, "utf8")) as T[],
        source: "local-storage",
      };
    }
  } catch {
    // ignore
  }

  return { items: [], source: "empty" };
}

const globalObjCache: Map<string, string> =
  ((globalThis as unknown as { __festivoObjCache?: Map<string, string> }).__festivoObjCache ||=
    new Map<string, string>());

export async function loadFestivoJsonObject<T>(
  fileKey: string,
  fallback: T
): Promise<{ data: T; source: string }> {
  const isVercel = Boolean(process.env.VERCEL);

  // Na Verceli beží každá API routa (/api/outreach vs /api/inbox) v samostatnej inštancii,
  // preto RAM cache používame iba lokálne; na Verceli čítame vždy čerstvé dáta zo Supabase.
  if (!isVercel) {
    const cached = globalObjCache.get(fileKey);
    if (cached) {
      try {
        return { data: JSON.parse(cached) as T, source: "memory-fresh" };
      } catch {
        // fallback
      }
    }
  }

  if (hasSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      // Signed URL + no-store obíde 3600s CDN cache Supabase Storage
      const { data: signed, error: signErr } = await client.storage
        .from(BUCKET_NAME)
        .createSignedUrl(fileKey, 60);
      if (signed?.signedUrl) {
        const res = await fetch(`${signed.signedUrl}&cb=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          const text = await res.text();
          globalObjCache.set(fileKey, text);
          return { data: JSON.parse(text) as T, source: "supabase-cloud" };
        }
      } else if (signErr && !/not found|object not found/i.test(String(signErr.message || ""))) {
        const { data: blob, error } = await client.storage.from(BUCKET_NAME).download(fileKey);
        if (!error && blob) {
          const text = await blob.text();
          globalObjCache.set(fileKey, text);
          return { data: JSON.parse(text) as T, source: "supabase-cloud" };
        }
      }
    } catch (err) {
      console.warn("[FestivoStorage] loadFestivoJsonObject supabase warning:", err);
    }
  }

  try {
    const localPath = path.join(process.cwd(), "data", fileKey);
    if (fs.existsSync(localPath)) {
      const text = fs.readFileSync(localPath, "utf8");
      globalObjCache.set(fileKey, text);
      return {
        data: JSON.parse(text) as T,
        source: "local-storage",
      };
    }
  } catch {
    // ignore
  }

  return { data: fallback, source: "default" };
}

export async function saveFestivoJsonObject<T>(
  fileKey: string,
  payload: T
): Promise<{ savedToSupabase: boolean; supabaseError?: string }> {
  let savedToSupabase = false;
  let supabaseError: string | undefined;
  const serialized = JSON.stringify(payload, null, 2);
  globalObjCache.set(fileKey, serialized);

  if (!process.env.VERCEL) {
    try {
      const dataDir = path.join(process.cwd(), "data");
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      fs.writeFileSync(path.join(dataDir, fileKey), serialized, "utf8");
    } catch (fsErr) {
      console.warn("Local object storage warning:", fsErr);
    }
  }

  if (hasSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const bucketRes = await ensureBucket();
      if (!bucketRes.ok) {
        supabaseError = bucketRes.error;
      }

      const bytes = new Uint8Array(Buffer.from(serialized, "utf8"));
      let { error: uploadErr } = await client.storage.from(BUCKET_NAME).upload(fileKey, bytes, {
        contentType: "application/json",
        cacheControl: "0",
        upsert: true,
      });

      // Ak prvý pokus zlyhal na chýbajúcom buckete, vytvoríme ho ešte raz a zopakujeme upload
      if (uploadErr && /bucket not found/i.test(String(uploadErr.message || ""))) {
        await client.storage.createBucket(BUCKET_NAME, { public: false });
        const retry = await client.storage.from(BUCKET_NAME).upload(fileKey, bytes, {
          contentType: "application/json",
          cacheControl: "0",
          upsert: true,
        });
        uploadErr = retry.error;
      }

      if (!uploadErr) {
        savedToSupabase = true;
        supabaseError = undefined;
      } else {
        supabaseError = uploadErr.message;
        console.error("[FestivoStorage] saveFestivoJsonObject upload error:", uploadErr);
      }
    } catch (err: unknown) {
      supabaseError = err instanceof Error ? err.message : String(err);
      console.error("[FestivoStorage] saveFestivoJsonObject exception:", err);
    }
  } else {
    supabaseError = "Chýba SUPABASE_URL (alebo NEXT_PUBLIC_SUPABASE_URL) alebo SUPABASE_SERVICE_ROLE_KEY.";
  }

  return { savedToSupabase, supabaseError };
}
