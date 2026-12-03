import type { IncidentTicket, SopDocument } from '../src/types/domain';

/**
 * Realistic Industrial Manufacturing & Smart Factory Demo Dataset
 *
 * Contains:
 * - 4 Confluence SOP pages (3 with intentional field-ops drift + 1 healthy baseline SOP)
 * - 18 Closed JSM Incident tickets:
 *     Cluster 1 (6 tickets): CNC-5X-400 Spindle Overheating -> outdated coolant temp threshold & missing micro-filter flush step
 *     Cluster 2 (5 tickets): PUMP-CL-220 Coolant Pressure Drop -> obsolete Buna-N O-ring part replaced by Viton FKM-75 + torque spec update
 *     Cluster 3 (5 tickets): PLC-S7-1500 Safety Fault Recovery -> missing firmware v4.2 watchdog reset & interlock verification step
 *     Noise (2 tickets): Routine operator badge / lighting issues (should NOT trigger SOP drift)
 */

export const SEED_SOPS: SopDocument[] = [
  {
    pageId: 'sop-page-101',
    spaceKey: 'SOP',
    title: 'SOP-101: CNC-5X-400 Spindle Overheating Troubleshooting',
    version: 4,
    webUrl: 'https://your-site.atlassian.net/wiki/spaces/SOP/pages/sop-page-101',
    equipmentTags: ['CNC-5X-400', 'spindle', 'coolant', 'thermal'],
    updatedAt: '2025-08-14T09:00:00Z',
    sections: [],
    rawStorageHtml: [
      '<h2>1. Purpose &amp; Scope</h2>',
      '<p>Standard operating procedure for diagnosing and resolving spindle thermal alarm E-402 on CNC-5X-400 5-axis machining centers in Plant Hall B.</p>',
      '<h2>2. Thermal Thresholds &amp; Inspection</h2>',
      '<p>Verify spindle bearing temperature via HMI Diagnostics screen. Normal operating limit is 68 C; trigger manual cooldown if bearing temperature exceeds 72 C.</p>',
      '<p>Inspect primary coolant reservoir level and verify chiller outlet temperature is below 24 C.</p>',
      '<h2>3. Corrective Procedure</h2>',
      '<p>Step 1: Pause active CNC program and retract spindle to safe Z-home position.</p>',
      '<p>Step 2: Run spindle at 1,500 RPM free-spin for 10 minutes while coolant circulates.</p>',
      '<p>Step 3: Reset Alarm E-402 on HMI and resume production batch.</p>',
      '<h2>4. Safety &amp; Escalation</h2>',
      '<p>Wear heat-resistant gloves when checking spindle housing. Escalate to Maintenance Level 2 if alarm recurs within 24 hours.</p>',
    ].join('\n'),
  },
  {
    pageId: 'sop-page-202',
    spaceKey: 'SOP',
    title: 'SOP-202: PUMP-CL-220 High-Pressure Coolant Pump Seal Maintenance',
    version: 3,
    webUrl: 'https://your-site.atlassian.net/wiki/spaces/SOP/pages/sop-page-202',
    equipmentTags: ['PUMP-CL-220', 'coolant-pump', 'seal', 'pressure-drop'],
    updatedAt: '2025-06-03T11:30:00Z',
    sections: [],
    rawStorageHtml: [
      '<h2>1. Purpose &amp; Scope</h2>',
      '<p>Maintenance and seal replacement procedure for PUMP-CL-220 high-pressure coolant delivery pumps experiencing discharge pressure drop below 40 bar.</p>',
      '<h2>2. Required Replacement Parts</h2>',
      '<p>Install OEM Buna-N rubber O-ring kit (Part #OR-220-BN) on the intake manifold flange and mechanical shaft seal cartridge (Part #SC-220-STD).</p>',
      '<h2>3. Reassembly &amp; Torque Specification</h2>',
      '<p>Step 1: Isolate pump breaker LOTO-220 and bleed residual line pressure to 0 bar.</p>',
      '<p>Step 2: Replace flange O-ring and reassemble manifold bolts in star pattern tightened to 28 Nm.</p>',
      '<p>Step 3: Prime pump housing and verify discharge pressure stabilizes at 45 bar for 5 minutes.</p>',
      '<h2>4. Post-Maintenance Verification</h2>',
      '<p>Log seal replacement date in CMMS and inspect for weeping after 1 hour of operation.</p>',
    ].join('\n'),
  },
  {
    pageId: 'sop-page-303',
    spaceKey: 'SOP',
    title: 'SOP-303: PLC-S7-1500 Line 3 Safety Interlock Fault Recovery',
    version: 2,
    webUrl: 'https://your-site.atlassian.net/wiki/spaces/SOP/pages/sop-page-303',
    equipmentTags: ['PLC-S7-1500', 'plc', 'interlock', 'watchdog', 'line-3'],
    updatedAt: '2025-04-21T14:15:00Z',
    sections: [],
    rawStorageHtml: [
      '<h2>1. Purpose &amp; Scope</h2>',
      '<p>Recovery procedure when Line 3 assembly cell halts due to PLC-S7-1500 safety interlock fault F-901 or PROFIsafe communication timeout.</p>',
      '<h2>2. Fault Diagnostics</h2>',
      '<p>Check red SF LED on PLC-S7-1500 CPU module and confirm all light curtains and E-stop mushrooms on Line 3 are released.</p>',
      '<h2>3. Recovery Sequence</h2>',
      '<p>Step 1: Turn PLC keyswitch from RUN to STOP, wait 5 seconds, then return to RUN.</p>',
      '<p>Step 2: Press blue Safety Acknowledge pushbutton on HMI Cabinet 3A.</p>',
      '<p>Step 3: Restart Line 3 conveyor in manual jog mode before switching back to AUTO.</p>',
      '<h2>4. Escalation</h2>',
      '<p>If fault F-901 persists after keyswitch reset, contact Controls Engineering.</p>',
    ].join('\n'),
  },
  {
    pageId: 'sop-page-404',
    spaceKey: 'SOP',
    title: 'SOP-404: AGV-900 Battery Swap & Charging Bay Inspection',
    version: 5,
    webUrl: 'https://your-site.atlassian.net/wiki/spaces/SOP/pages/sop-page-404',
    equipmentTags: ['AGV-900', 'battery', 'charging-bay'],
    updatedAt: '2026-10-12T08:00:00Z',
    sections: [],
    rawStorageHtml: [
      '<h2>1. Purpose &amp; Scope</h2>',
      '<p>Routine lithium battery swap and dock terminal inspection for AGV-900 warehouse transport units.</p>',
      '<h2>2. Swap Procedure</h2>',
      '<p>Dock AGV-900 at Bay 1-4, verify state of charge below 25%, engage magnetic lock release, and insert charged pack until green latch indicator illuminates.</p>',
    ].join('\n'),
  },
];

export const SEED_INCIDENTS: IncidentTicket[] = [
  // ================= CLUSTER 1: CNC-5X-400 Spindle Overheating =================
  {
    id: '10101',
    key: 'OPS-101',
    summary: 'CNC-5X-400 Alarm E-402 spindle overheating recurred 20 mins after SOP-101 reset',
    description:
      'Spindle bearing temp spiked to 66 C during titanium milling on Unit #3. Followed SOP-101 free-spin and reset, but alarm E-402 tripped again within 20 minutes.',
    resolutionNotes:
      'Found inline 5-micron spindle coolant micro-filter (MF-400) 85% clogged with fine titanium swarf, starving internal bearing jacket flow even though main tank looked full. Back-flushed and replaced MF-400 cartridge, verified coolant flow rate >= 18 L/min on inline flowmeter. Also note: since switching to Ti-6Al-4V alloy batch, bearing cooldown must be triggered at 62 C (not 72 C) to avoid thermal seizure.',
    comments: [
      {
        author: 'Marcus Chen (Senior Field Tech)',
        body: 'SOP-101 still says 72 C threshold and never mentions checking inline micro-filter MF-400 or verifying >= 18 L/min flow rate. Free-spinning with a clogged micro-filter actually makes heat worse.',
        createdAt: '2026-11-12T10:25:00Z',
      },
    ],
    equipmentId: 'CNC-5X-400',
    component: 'Spindle Cooling',
    labels: ['cnc-5x-400', 'alarm-e402', 'overheating', 'sop-drift'],
    severity: 'CRITICAL',
    status: 'Closed',
    closedAt: '2026-11-12T11:40:00Z',
    assignee: 'Marcus Chen',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-101',
  },
  {
    id: '10102',
    key: 'OPS-104',
    summary: 'CNC-5X-400 Unit #1 thermal shutdown E-402 — clogged MF-400 micro-filter',
    description:
      'Bearing temperature climbed from 58 C to 65 C rapidly during high-RPM finishing pass. Chiller outlet read normal at 20 C.',
    resolutionNotes:
      'Replaced clogged 5-micron inline coolant micro-filter (MF-400) during Ti-6Al-4V finishing batch and purged air lock from spindle jacket bleed valve. Flowmeter recovered from 7 L/min to 21 L/min (spec minimum 18 L/min). Triggering cooldown at 62 C prevented bearing damage.',
    comments: [
      {
        author: 'Elena Rostova (Shift Lead)',
        body: 'Second unit this week with exact same MF-400 blockage. Must add inline flowmeter check (>= 18 L/min) and MF-400 inspection before any free-spin step.',
        createdAt: '2026-11-15T14:10:00Z',
      },
    ],
    equipmentId: 'CNC-5X-400',
    component: 'Spindle Cooling',
    labels: ['cnc-5x-400', 'alarm-e402', 'overheating'],
    severity: 'CRITICAL',
    status: 'Closed',
    closedAt: '2026-11-15T15:00:00Z',
    assignee: 'Elena Rostova',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-104',
  },
  {
    id: '10103',
    key: 'OPS-108',
    summary: 'CNC-5X-400 Unit #4 repeated E-402 after night shift ran SOP-101 free-spin',
    description:
      'Night operator waited until 72 C per SOP-101 and ran 1,500 RPM free-spin for 10 min. Bearing temp jumped to 78 C and triggered emergency stop.',
    resolutionNotes:
      'Confirmed MF-400 coolant micro-filter differential pressure exceeded 1.8 bar. Replaced MF-400 cartridge, bled spindle coolant jacket, and verified 19.5 L/min flow before restarting. Do NOT run 1,500 RPM free-spin until coolant flow >= 18 L/min is confirmed.',
    comments: [
      {
        author: 'Marcus Chen (Senior Field Tech)',
        body: 'Critical safety note: running free-spin while MF-400 is blocked risks permanent spindle cartridge seizure ($48k part). Threshold must be lowered to 62 C.',
        createdAt: '2026-11-18T07:50:00Z',
      },
    ],
    equipmentId: 'CNC-5X-400',
    component: 'Spindle Cooling',
    labels: ['cnc-5x-400', 'alarm-e402', 'overheating'],
    severity: 'CRITICAL',
    status: 'Closed',
    closedAt: '2026-11-18T09:15:00Z',
    assignee: 'Marcus Chen',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-108',
  },
  {
    id: '10104',
    key: 'OPS-112',
    summary: 'CNC-5X-400 Unit #2 bearing temp hit 64 C with chiller normal',
    description:
      'Early warning noticed by operator at 63 C. Paused batch before E-402 hard trip.',
    resolutionNotes:
      'Inspected inline flowmeter: read 11 L/min (below 18 L/min minimum). Replaced MF-400 5-micron micro-filter cartridge and bled spindle cooling line. Flow restored to 20 L/min and operating temp stabilized at 51 C.',
    comments: [],
    equipmentId: 'CNC-5X-400',
    component: 'Spindle Cooling',
    labels: ['cnc-5x-400', 'overheating'],
    severity: 'HIGH',
    status: 'Closed',
    closedAt: '2026-11-21T16:20:00Z',
    assignee: 'Devon Patel',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-112',
  },
  {
    id: '10105',
    key: 'OPS-116',
    summary: 'CNC-5X-400 Unit #3 E-402 alarm — chiller outlet 21 C, jacket flow low',
    description:
      'Alarm triggered during night run. Operator checked main tank level (full) and chiller (21 C) per SOP-101, could not find cause.',
    resolutionNotes:
      'Found MF-400 differential pressure at 2.1 bar (above 1.8 bar swap limit). Swapped MF-400 filter, confirmed >= 18 L/min flow rate, and completed 5-minute low-speed verification at 800 RPM before resuming.',
    comments: [],
    equipmentId: 'CNC-5X-400',
    component: 'Spindle Cooling',
    labels: ['cnc-5x-400', 'alarm-e402', 'overheating'],
    severity: 'HIGH',
    status: 'Closed',
    closedAt: '2026-11-25T06:45:00Z',
    assignee: 'Marcus Chen',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-116',
  },
  {
    id: '10106',
    key: 'OPS-119',
    summary: 'CNC-5X-400 Unit #5 early thermal spike to 63 C',
    description:
      'Spindle temperature crept above 62 C after 14 hours of continuous cutting.',
    resolutionNotes:
      'Caught early using new 62 C action limit. Inline flowmeter dropped to 14 L/min; swapped MF-400 5-micron micro-filter and purged coolant jacket air bleed valve. Flow returned to 21 L/min, followed by 5-minute low-speed verification at 800 RPM.',
    comments: [],
    equipmentId: 'CNC-5X-400',
    component: 'Spindle Cooling',
    labels: ['cnc-5x-400', 'overheating'],
    severity: 'HIGH',
    status: 'Closed',
    closedAt: '2026-11-29T13:10:00Z',
    assignee: 'Elena Rostova',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-119',
  },

  // ================= CLUSTER 2: PUMP-CL-220 Coolant Pressure Drop =================
  {
    id: '10201',
    key: 'OPS-102',
    summary: 'PUMP-CL-220 Bay 2 discharge pressure dropped to 26 bar 48h after seal swap',
    description:
      'Replaced intake manifold O-ring using SOP-202 Buna-N kit (Part #OR-220-BN) two days ago. Flange began leaking synthetic ester coolant today.',
    resolutionNotes:
      'Root cause: synthetic ester coolant (EcoCool-SX introduced in Q3) chemically swells and degrades standard Buna-N O-rings (#OR-220-BN). Replaced with Viton FKM-75 O-ring kit (Part #OR-220-VT) and increased manifold bolt torque from 28 Nm to 34 Nm in two-stage star pattern (17 Nm then 34 Nm). Zero leaks at 45 bar.',
    comments: [
      {
        author: 'Priya Nair (Reliability Eng)',
        body: 'Confirmed with chemical supplier: Buna-N is incompatible with EcoCool-SX synthetic ester coolant. All PUMP-CL-220 units must migrate to Viton FKM-75 (#OR-220-VT) and 34 Nm torque.',
        createdAt: '2026-11-13T15:30:00Z',
      },
    ],
    equipmentId: 'PUMP-CL-220',
    component: 'Coolant Delivery',
    labels: ['pump-cl-220', 'pressure-drop', 'seal-leak'],
    severity: 'HIGH',
    status: 'Closed',
    closedAt: '2026-11-13T17:00:00Z',
    assignee: 'Priya Nair',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-102',
  },
  {
    id: '10202',
    key: 'OPS-106',
    summary: 'PUMP-CL-220 Bay 1 weeping coolant at manifold flange, pressure 31 bar',
    description:
      'Pressure dropped below 40 bar threshold during afternoon shift. Visual inspection shows swollen Buna-N O-ring extruding from flange.',
    resolutionNotes:
      'Removed degraded Buna-N #OR-220-BN O-ring. Cleaned flange mating surface with isopropyl alcohol, installed Viton FKM-75 kit (#OR-220-VT), torqued bolts in two stages (17 Nm -> 34 Nm), and pressure-tested at 45 bar for 15 minutes (extended from 5 minutes to catch slow weeping).',
    comments: [],
    equipmentId: 'PUMP-CL-220',
    component: 'Coolant Delivery',
    labels: ['pump-cl-220', 'pressure-drop', 'seal-leak'],
    severity: 'HIGH',
    status: 'Closed',
    closedAt: '2026-11-17T11:20:00Z',
    assignee: 'Devon Patel',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-106',
  },
  {
    id: '10203',
    key: 'OPS-110',
    summary: 'PUMP-CL-220 Bay 4 severe seal blowout — Buna-N kit installed by contractor',
    description:
      'Contractor followed SOP-202 literally and installed Part #OR-220-BN at 28 Nm. Seal failed within 36 hours causing floor coolant spill.',
    resolutionNotes:
      'Cleaned EcoCool-SX coolant spill, quarantined remaining #OR-220-BN stock for Bay 1-4, installed Viton FKM-75 O-ring kit (#OR-220-VT) torqued to 34 Nm (two-stage star pattern), and ran 15-minute pressure hold at 45 bar. Zero leakage observed.',
    comments: [
      {
        author: 'Priya Nair (Reliability Eng)',
        body: 'Urgent SOP-202 update needed! Contractors keep pulling obsolete #OR-220-BN because Confluence still lists it.',
        createdAt: '2026-11-20T09:10:00Z',
      },
    ],
    equipmentId: 'PUMP-CL-220',
    component: 'Coolant Delivery',
    labels: ['pump-cl-220', 'pressure-drop', 'safety-spill'],
    severity: 'CRITICAL',
    status: 'Closed',
    closedAt: '2026-11-20T12:00:00Z',
    assignee: 'Priya Nair',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-110',
  },
  {
    id: '10204',
    key: 'OPS-114',
    summary: 'PUMP-CL-220 Bay 3 discharge pressure oscillated 34-38 bar',
    description:
      'Manifold flange damp with EcoCool-SX coolant. Previous maintenance used Buna-N O-ring at 28 Nm.',
    resolutionNotes:
      'Swapped to Viton FKM-75 (#OR-220-VT), torqued flange bolts in two stages to 34 Nm, and held 45 bar for 15 minutes with zero pressure drop.',
    comments: [],
    equipmentId: 'PUMP-CL-220',
    component: 'Coolant Delivery',
    labels: ['pump-cl-220', 'pressure-drop'],
    severity: 'HIGH',
    status: 'Closed',
    closedAt: '2026-11-24T14:40:00Z',
    assignee: 'Devon Patel',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-114',
  },
  {
    id: '10205',
    key: 'OPS-118',
    summary: 'PUMP-CL-220 Bay 2 preventive inspection caught flange bolt relaxation at 28 Nm',
    description:
      'During weekly check, found bolts backed off slightly on pump reassembled at old 28 Nm torque.',
    resolutionNotes:
      'Verified Viton FKM-75 (#OR-220-VT) seal intact, re-torqued manifold bolts to 34 Nm in two-stage star pattern, and verified 15-minute 45 bar stability.',
    comments: [],
    equipmentId: 'PUMP-CL-220',
    component: 'Coolant Delivery',
    labels: ['pump-cl-220', 'seal-leak'],
    severity: 'MEDIUM',
    status: 'Closed',
    closedAt: '2026-11-28T10:30:00Z',
    assignee: 'Priya Nair',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-118',
  },

  // ================= CLUSTER 3: PLC-S7-1500 Safety Fault Recovery =================
  {
    id: '10301',
    key: 'OPS-103',
    summary: 'PLC-S7-1500 Line 3 stuck in F-901 fault after SOP-303 keyswitch reset',
    description:
      'After light curtain trip on Line 3, keyswitch STOP->RUN per SOP-303 did not clear SF LED. Line halted for 95 minutes.',
    resolutionNotes:
      'Since PLC firmware upgrade to v4.2, PROFIsafe watchdog latch requires clearing the F-IO passivated channel via HMI Diagnostics -> PROFIsafe -> "Reintegrate F-IO" BEFORE pressing Safety Acknowledge, and waiting at least 15 seconds (not 5 seconds) in STOP mode if power-cycling. Also must verify dual-channel relay K1/K2 green status on Safety Relay Module before switching to AUTO.',
    comments: [
      {
        author: 'Liam OConnor (Controls Eng)',
        body: 'Firmware v4.2 changed PROFIsafe passivation behavior. The old 5-second keyswitch toggle in SOP-303 leaves F-IO modules passivated.',
        createdAt: '2026-11-14T08:45:00Z',
      },
    ],
    equipmentId: 'PLC-S7-1500',
    component: 'Line 3 Controls',
    labels: ['plc-s7-1500', 'fault-f901', 'profisafe'],
    severity: 'CRITICAL',
    status: 'Closed',
    closedAt: '2026-11-14T10:15:00Z',
    assignee: 'Liam OConnor',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-103',
  },
  {
    id: '10302',
    key: 'OPS-107',
    summary: 'PLC-S7-1500 Line 3 F-901 PROFIsafe timeout — keyswitch reset failed',
    description:
      'E-stop pressed during pallet jam. Operator cleared jam and cycled keyswitch 5 seconds per SOP-303; F-901 stayed latched.',
    resolutionNotes:
      'Executed firmware v4.2 recovery: held STOP for 15 seconds, switched to RUN, ran HMI Diagnostics -> PROFIsafe -> "Reintegrate F-IO", verified Safety Relay K1/K2 both green, then pressed blue Safety Acknowledge. Line resumed in 6 minutes.',
    comments: [],
    equipmentId: 'PLC-S7-1500',
    component: 'Line 3 Controls',
    labels: ['plc-s7-1500', 'fault-f901', 'profisafe'],
    severity: 'HIGH',
    status: 'Closed',
    closedAt: '2026-11-17T19:30:00Z',
    assignee: 'Liam OConnor',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-107',
  },
  {
    id: '10303',
    key: 'OPS-111',
    summary: 'PLC-S7-1500 Line 3 safety interlock won’t acknowledge after gate open',
    description:
      'Maintenance gate opened to clear sensor dust. SOP-303 steps failed to clear red SF LED.',
    resolutionNotes:
      'F-IO channel remained passivated under firmware v4.2. Used HMI Diagnostics -> PROFIsafe -> "Reintegrate F-IO" prior to blue Safety Acknowledge button, and confirmed K1/K2 dual-channel relay LEDs solid green before entering AUTO mode.',
    comments: [],
    equipmentId: 'PLC-S7-1500',
    component: 'Line 3 Controls',
    labels: ['plc-s7-1500', 'fault-f901', 'interlock'],
    severity: 'HIGH',
    status: 'Closed',
    closedAt: '2026-11-22T05:40:00Z',
    assignee: 'Elena Rostova',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-111',
  },
  {
    id: '10304',
    key: 'OPS-115',
    summary: 'PLC-S7-1500 Line 3 unscheduled downtime — 5s STOP cycle insufficient',
    description:
      'Night shift technician toggled PLC keyswitch for 5 seconds three times with no effect on F-901.',
    resolutionNotes:
      'Waited full 15 seconds in STOP to let PROFIsafe watchdog timers discharge on firmware v4.2, switched to RUN, executed "Reintegrate F-IO" on HMI Cabinet 3A, checked K1/K2 green status, then acknowledged safety.',
    comments: [],
    equipmentId: 'PLC-S7-1500',
    component: 'Line 3 Controls',
    labels: ['plc-s7-1500', 'fault-f901'],
    severity: 'HIGH',
    status: 'Closed',
    closedAt: '2026-11-26T04:15:00Z',
    assignee: 'Liam OConnor',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-115',
  },
  {
    id: '10305',
    key: 'OPS-120',
    summary: 'PLC-S7-1500 Line 3 F-901 after brief voltage sag',
    description:
      'Momentary grid dip tripped PROFIsafe modules into passivation.',
    resolutionNotes:
      'Followed v4.2 procedure: 15-second STOP hold, RUN, HMI Diagnostics -> PROFIsafe -> "Reintegrate F-IO", verified K1/K2 dual-channel safety relays green, then Safety Acknowledge.',
    comments: [],
    equipmentId: 'PLC-S7-1500',
    component: 'Line 3 Controls',
    labels: ['plc-s7-1500', 'fault-f901', 'profisafe'],
    severity: 'MEDIUM',
    status: 'Closed',
    closedAt: '2026-11-30T11:05:00Z',
    assignee: 'Liam OConnor',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-120',
  },

  // ================= NOISE / NON-DRIFT TICKETS =================
  {
    id: '10901',
    key: 'OPS-105',
    summary: 'Plant Hall B overhead LED fixture flickering near aisle 4',
    description: 'Facility lighting ballast flickering above walkway.',
    resolutionNotes: 'Replaced LED driver module on fixture B4-12. No production equipment affected.',
    comments: [],
    equipmentId: 'FACILITY-LIGHT',
    component: 'Facilities',
    labels: ['facilities', 'lighting'],
    severity: 'LOW',
    status: 'Closed',
    closedAt: '2026-11-16T12:00:00Z',
    assignee: 'Facilities Desk',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-105',
  },
  {
    id: '10902',
    key: 'OPS-113',
    summary: 'Operator RFID badge reader slow at Loading Dock East',
    description: 'Badge tap takes 3 seconds to unlock personnel door.',
    resolutionNotes: 'Cleaned reader housing and re-seated PoE ethernet cable. Normal unlock restored.',
    comments: [],
    equipmentId: 'ACCESS-BADGE',
    component: 'Security',
    labels: ['access-control'],
    severity: 'LOW',
    status: 'Closed',
    closedAt: '2026-11-23T09:30:00Z',
    assignee: 'IT Support',
    webUrl: 'https://your-site.atlassian.net/browse/OPS-113',
  },
];
