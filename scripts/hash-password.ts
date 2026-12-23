import { hashPassword } from '@video-workflow/core/auth';

const password = process.argv[2];
if (!password || password.length < 8) {
  console.error('Usage: pnpm hash-password <password> (minimum 8 characters)');
  process.exit(1);
}
console.log(hashPassword(password));
