require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();

if (!supabaseUrl || !supabaseKey) {
  console.log('❌ SUPABASE_URL ya SUPABASE_SERVICE_ROLE_KEY nahi mili!');
  console.log('Northflank me Env wali jagah me daalo, Build arguments me nahi!');
  console.log('URL mili:', supabaseUrl ? 'HAAN' : 'NAHI');
  console.log('KEY mili:', supabaseKey ? 'HAAN' : 'NAHI');
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
});

module.exports = supabase;