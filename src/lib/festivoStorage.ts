import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";

const BUCKET_NAME = "admin-private";

export const supabaseAdmin = createClient(
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://dummy.supabase.co",
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "dummy_key",
  { auth: { autoRefreshToken: false, persistSession: false } }
);

async function ensureBucket() {
  try {
    await supabaseAdmin.storage.createBucket(BUCKET_NAME, { public: false });
  } catch {
    // Bucket už existuje (vytvorený pri FreshGap)
  }
}

export async function saveFestivoJsonItem<T extends Record<string, unknown>>(
  fileKey: "festivo_leads.json" | "festivo_scans.json",
  newItem: T
): Promise<{ savedToSupabase: boolean }> {
  let savedToSupabase = false;

  // 1. Zápis do existujúceho Supabase Storage bucketu (admin-private) cez HTTPS IPv4
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      await ensureBucket();
      let currentList: T[] = [];
      const { data: existingBlob } = await supabaseAdmin.storage
        .from(BUCKET_NAME)
        .download(fileKey);

      if (existingBlob) {
        const text = await existingBlob.text();
        currentList = JSON.parse(text);
      }

      currentList.unshift(newItem);

      const { error: uploadErr } = await supabaseAdmin.storage
        .from(BUCKET_NAME)
        .upload(fileKey, Buffer.from(JSON.stringify(currentList, null, 2), "utf8"), {
          contentType: "application/json",
          cacheControl: "0",
          upsert: true,
        });

      if (!uploadErr) {
        savedToSupabase = true;
      }
    } catch (err) {
      console.warn("Supabase storage sync warning:", err);
    }
  }

  // 2. Zápis do lokálneho súboru v data/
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

  return { savedToSupabase };
}

export async function loadFestivoJsonList<T>(
  fileKey: "festivo_leads.json" | "festivo_scans.json"
): Promise<{ items: T[]; source: string }> {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const { data: blob, error } = await supabaseAdmin.storage
        .from(BUCKET_NAME)
        .download(fileKey);
      if (!error && blob) {
        const text = await blob.text();
        return { items: JSON.parse(text) as T[], source: "supabase-cloud" };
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
  const cached = globalObjCache.get(fileKey);
  if (cached) {
    try {
      return { data: JSON.parse(cached) as T, source: "memory-fresh" };
    } catch {
      // fallback
    }
  }

  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      // Signed URL + no-store obíde 3600s CDN cache Supabase Storage
      const { data: signed } = await supabaseAdmin.storage
        .from(BUCKET_NAME)
        .createSignedUrl(fileKey, 60);
      if (signed?.signedUrl) {
        const res = await fetch(`${signed.signedUrl}&cb=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          const text = await res.text();
          globalObjCache.set(fileKey, text);
          return { data: JSON.parse(text) as T, source: "supabase-cloud" };
        }
      }
      const { data: blob, error } = await supabaseAdmin.storage
        .from(BUCKET_NAME)
        .download(fileKey);
      if (!error && blob) {
        const text = await blob.text();
        globalObjCache.set(fileKey, text);
        return { data: JSON.parse(text) as T, source: "supabase-cloud" };
      }
    } catch {
      // fallback na lokálny súbor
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
): Promise<{ savedToSupabase: boolean }> {
  let savedToSupabase = false;
  const serialized = JSON.stringify(payload, null, 2);
  globalObjCache.set(fileKey, serialized);

  try {
    const dataDir = path.join(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(path.join(dataDir, fileKey), serialized, "utf8");
  } catch (fsErr) {
    console.warn("Local object storage warning:", fsErr);
  }

  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      await ensureBucket();
      const { error: uploadErr } = await supabaseAdmin.storage
        .from(BUCKET_NAME)
        .upload(fileKey, Buffer.from(serialized, "utf8"), {
          contentType: "application/json",
          cacheControl: "0",
          upsert: true,
        });
      if (!uploadErr) {
        savedToSupabase = true;
      }
    } catch (err) {
      console.warn("Supabase object sync warning:", err);
    }
  }

  return { savedToSupabase };
}
