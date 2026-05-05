/**
 * seed-demo-data.ts
 * Assigns the demo patient to the demo doctor via care_team,
 * registers a demo device, and assigns it to the demo patient.
 *
 * Run with: npm run db:seed-demo
 *
 * Safe to re-run — all operations are idempotent.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const DEMO_DEVICE_ID = 'demo-device-001';

async function main() {
  // ── Look up seed users ────────────────────────────────────────────────────
  const doctorUser = await prisma.user.findUnique({ where: { email: 'doctor@test.com' } });
  const patientUser = await prisma.user.findUnique({ where: { email: 'patient@test.com' } });

  if (!doctorUser)  throw new Error('doctor@test.com not found — run npm run db:seed first');
  if (!patientUser) throw new Error('patient@test.com not found — run npm run db:seed first');

  // ── Get their domain records ──────────────────────────────────────────────
  const doctor  = await prisma.doctor.findUnique({ where: { userId: doctorUser.id } });
  const patient = await prisma.patient.findUnique({ where: { userId: patientUser.id } });

  if (!doctor)  throw new Error('Doctor record missing');
  if (!patient) throw new Error('Patient record missing');

  console.log(`Doctor  id: ${doctor.doctorId}`);
  console.log(`Patient id: ${patient.id}`);

  // ── Assign patient to doctor via care_team ────────────────────────────────
  const careTeam = await prisma.careTeam.upsert({
    where: { doctorId_patientId: { doctorId: doctor.doctorId, patientId: patient.id } },
    update: {},
    create: {
      doctorId:     doctor.doctorId,
      patientId:    patient.id,
      relationship: 'primary',
    },
  });
  console.log(`✔ care_team row ${careTeam.id}: doctor ${doctor.doctorId} → patient ${patient.id}`);

  // ── Register demo device ──────────────────────────────────────────────────
  const device = await prisma.device.upsert({
    where:  { deviceId: DEMO_DEVICE_ID },
    update: {},
    create: {
      deviceId:     DEMO_DEVICE_ID,
      label:        'Demo Wristband #1',
      hardwareModel: 'ESP32-S3',
      deviceType:   'multi_sensor',
      connectionStatus: 'connected',
    },
  });
  console.log(`✔ device: ${device.deviceId} (${device.label})`);

  // ── Close any previously open assignment for this patient ────────────────
  await prisma.patientDeviceAssignment.updateMany({
    where: { patientId: patient.id, validTo: null },
    data:  { validTo: new Date() },
  });

  // ── Create new active assignment ──────────────────────────────────────────
  const assignment = await prisma.patientDeviceAssignment.create({
    data: {
      patientId: patient.id,
      deviceId:  DEMO_DEVICE_ID,
      validFrom: new Date(),
    },
  });
  console.log(`✔ assignment id ${assignment.id}: device ${DEMO_DEVICE_ID} → patient ${patient.id}`);

  console.log('\nDemo data ready:');
  console.log(`  Patient ID  : ${patient.id}`);
  console.log(`  Doctor  ID  : ${doctor.doctorId}`);
  console.log(`  Device  ID  : ${DEMO_DEVICE_ID}`);
  console.log('\nInfluxDB tag to write test data:');
  console.log(`  device_id="${DEMO_DEVICE_ID}"`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
