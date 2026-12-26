/**
 * 画面の応答に付ける「だれの画面か」の印の名前。
 * 付けるのは src/lib/supabase/middleware.ts、読むのは public/sw.js（同じ文字を直に書いている。食い違いは src/lib/sw.test.ts が見つける）。
 */
export const PAGE_OWNER_HEADER = "x-mamoru-user"
