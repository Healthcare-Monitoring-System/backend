/**
 * Seed demo users for local development.
 * Run with:  npm run db:seed
 *
 * Creates:
 *  - 1 demo organisation
 *  - doctor@test.com   → role=doctor  + Doctor row
 *  - patient@test.com  → role=patient + Patient row
 *  - admin@test.com    → role=admin
 *  - h_admin@test.com  → role=h_admin
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // ── Organisation ──────────────────────────────────────────────────────────
  const org = await prisma.organization.upsert({
    where:  { id: 1n },
    update: {},
    create: { id: 1n, name: 'Demo Hospital', address: '1 Health St', phone: '555-0100' },
  });
  console.log('✔ organization:', org.name);

  // ── Doctor user ───────────────────────────────────────────────────────────
  const doctorUser = await prisma.user.upsert({
    where:  { email: 'doctor@test.com' },
    update: {},
    create: {
      email:          'doctor@test.com',
      firstName:      'Demo',
      lastName:       'Doctor',
      role:           'doctor',
      organizationId: org.id,
    },
  });
  await prisma.doctor.upsert({
    where:  { userId: doctorUser.id },
    update: {},
    create: { userId: doctorUser.id, organizationId: org.id },
  });
  console.log('✔ doctor user:', doctorUser.email);

  // ── Patient user ──────────────────────────────────────────────────────────
  const patientUser = await prisma.user.upsert({
    where:  { email: 'patient@test.com' },
    update: {},
    create: {
      email:          'patient@test.com',
      firstName:      'Demo',
      lastName:       'Patient',
      role:           'patient',
      organizationId: org.id,
    },
  });
  await prisma.patient.upsert({
    where:  { userId: patientUser.id },
    update: {},
    create: { userId: patientUser.id, organizationId: org.id },
  });
  console.log('✔ patient user:', patientUser.email);

  // ── Admin user ────────────────────────────────────────────────────────────
  const adminUser = await prisma.user.upsert({
    where:  { email: 'admin@test.com' },
    update: {},
    create: {
      email:          'admin@test.com',
      firstName:      'Demo',
      lastName:       'Admin',
      role:           'admin',
      organizationId: org.id,
    },
  });
  console.log('✔ admin user:', adminUser.email);

  // ── Hospital admin user ───────────────────────────────────────────────────
  const hAdminUser = await prisma.user.upsert({
    where:  { email: 'h_admin@test.com' },
    update: {},
    create: {
      email:          'h_admin@test.com',
      firstName:      'Demo',
      lastName:       'HAdmin',
      role:           'h_admin',
      organizationId: org.id,
    },
  });
  console.log('✔ h_admin user:', hAdminUser.email);

  console.log('\nSeed complete. Login credentials:');
  console.log('  doctor@test.com   / password');
  console.log('  patient@test.com  / password');
  console.log('  admin@test.com    / password');
  console.log('  h_admin@test.com  / password');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
