require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.log('❌ SUPABASE_URL ya SUPABASE_SERVICE_ROLE_KEY .env me nahi mila!');
  console.log('Check karo .env me ye 3 lines hain ya nahi:');
  console.log('SUPABASE_URL=https://tqbghuvacdcltnpjvdac.supabase.co');
  console.log('SUPABASE_ANON_KEY=...');
  console.log('SUPABASE_SERVICE_ROLE_KEY=...');
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
});

module.exports = supabase;