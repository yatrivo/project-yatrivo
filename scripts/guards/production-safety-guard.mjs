/**
 * Yatrivo Test & Automation Production Safety Guard
 *
 * Prevents test scripts and administrative seeders from executing
 * destructive operations or mutations against production infrastructure.
 */

export function assertTestEnvironment(scriptName = 'Test Script') {
  const isProduction = process.env.NODE_ENV === 'production';
  const isExplicitTestDb =
    process.env.IS_TEST_DATABASE === 'true' ||
    process.env.ALLOW_TEST_MUTATIONS === 'true';

  // 1. Strictly block execution if NODE_ENV is production and not explicitly authorized test DB
  if (isProduction && !isExplicitTestDb) {
    console.error(`\n❌ [SAFETY ABORT] ${scriptName} blocked: NODE_ENV is set to "production".`);
    console.error('Mutating operations and test scripts cannot be executed against production.');
    console.error('Please configure an isolated test database and set IS_TEST_DATABASE=true.\n');
    process.exit(1);
  }

  // 2. Protect against running mutations against the default production database
  const dbUrl = process.env.DATABASE_URL || '';
  if (dbUrl && !isExplicitTestDb) {
    console.error(`\n❌ [SAFETY ABORT] ${scriptName} blocked: mutating test script detected live database connection.`);
    console.error('To run mutation tests against an isolated test database, you must explicitly set:');
    console.error('  IS_TEST_DATABASE=true');
    console.error('in your environment before executing this script.\n');
    process.exit(1);
  }
}
