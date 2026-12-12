#!/bin/bash
# Time Off System Diagnostic Script
# Checks if database migrations have been applied

echo "🔍 Time Off System Database Diagnostic"
echo "========================================"
echo ""

# Check if supabase CLI is available
echo "1️⃣  Checking Supabase CLI..."
if command -v supabase &> /dev/null; then
    echo "   ✅ Supabase CLI found: $(supabase --version)"
else
    echo "   ❌ Supabase CLI not found"
    echo "   📖 Install from: https://supabase.com/docs/guides/cli/installation"
    exit 1
fi
echo ""

# Check if migrations exist in repo
echo "2️⃣  Checking migration files..."
MIGRATIONS=(
    "supabase/migrations/20261210200000_cp_time_off_requests.sql"
    "supabase/migrations/20261210210000_cp_time_off_operations.sql"
    "supabase/migrations/20261210220000_cp_time_off_seed_defaults.sql"
)

for migration in "${MIGRATIONS[@]}"; do
    if [ -f "$migration" ]; then
        echo "   ✅ Found: $migration"
    else
        echo "   ❌ Missing: $migration"
    fi
done
echo ""

# Check database connection
echo "3️⃣  Checking Supabase project connection..."
if supabase status &> /dev/null; then
    echo "   ✅ Connected to Supabase project"
else
    echo "   ❌ Not connected to Supabase project"
    echo "   💡 Run: supabase link (if first time)"
    exit 1
fi
echo ""

# Ask user if they want to apply migrations
echo "4️⃣  Ready to apply migrations?"
echo "   📝 This will:"
echo "      - Create 5 database tables (cp_time_off_*)"
echo "      - Create 7 RPC functions (cp_time_off_*)"
echo "      - Set up permission defaults"
echo ""
read -p "   Continue? (y/n) " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo ""
    echo "⏳ Applying migrations (this may take a minute)..."
    if supabase db push; then
        echo ""
        echo "✅ Migrations applied successfully!"
        echo ""
        echo "5️⃣  Verification:"
        echo "   Run the following SQL queries to verify:"
        echo ""
        echo "   -- Check tables"
        echo "   SELECT table_name FROM information_schema.tables"
        echo "   WHERE table_schema = 'public' AND table_name LIKE 'cp_time_off%';"
        echo ""
        echo "   -- Check functions"
        echo "   SELECT routine_name FROM information_schema.routines"
        echo "   WHERE routine_schema = 'public' AND routine_name LIKE 'cp_time_off%';"
        echo ""
        echo "🎉 Database setup complete! Restart your dev server: npm run dev"
    else
        echo "❌ Migration failed. Check error messages above."
        exit 1
    fi
else
    echo "   Skipped. Run 'supabase db push' when ready."
fi
