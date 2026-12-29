UPDATE users SET password_hash='$2b$10$hwtX0044dUqd1.BzEzPut.S84ufbI2VHu5Mp7OQP/4GUCmWKSOzd2',
  is_active=true, is_locked=false, failed_attempts=0
 WHERE username='sprint13_admin';
