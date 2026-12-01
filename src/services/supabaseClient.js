import { createClient } from '@supabase/supabase-js';

// A projekt URL-je és a publishable (nyilvános) kulcs szándékosan a kliensben van;
// az adatokat az RLS és a belépés védi. Titkos kulcs ide soha nem kerül.
const SUPABASE_URL = 'https://yykrimvaagjqqovkdjfo.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_K60mdX2e28vrwhjC7bgtDA_Dfn7NrY2';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});
