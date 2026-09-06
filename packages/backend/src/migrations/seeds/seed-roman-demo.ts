import { DataSource } from 'typeorm';
import { User } from '../../entities/User';
import { ProjectStatus } from '../../entities/Project';
import { MilestoneStatus } from '../../entities/Milestone';
import { Task, TaskPriority, TaskStatus } from '../../entities/Task';
import { BudgetCategory } from '../../entities/BudgetItem';
import { ProjectService } from '../../services/ProjectService';
import { MilestoneService } from '../../services/MilestoneService';
import { TaskService } from '../../services/TaskService';
import { BudgetService } from '../../services/BudgetService';

const TARGET_EMAIL = 'roman@renovator.com';

type SeedTask = {
  name: string;
  description: string;
  milestone: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: Date;
  completedDate?: Date;
  price: number;
  amount: number;
  unit?: string;
  notes?: string[];
  assigned?: boolean;
};

type SeedBudgetItem = {
  name: string;
  category: BudgetCategory;
  actualCost: number;
  milestone?: string;
  notes?: string;
};

type SeedProject = {
  name: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  description: string;
  startDate: Date;
  estimatedEndDate: Date;
  actualEndDate?: Date;
  status: ProjectStatus;
  totalEstimated: number;
  milestones: { name: string; description: string; targetDate: Date; status?: MilestoneStatus }[];
  tasks: SeedTask[];
  budgetItems: SeedBudgetItem[];
};

const d = (iso: string) => new Date(iso);

const DEMO_PROJECTS: SeedProject[] = [
  {
    name: 'Kitchen Remodel — Kovalenko Apartment',
    clientName: 'Olena Kovalenko',
    clientEmail: 'olena.kovalenko@example.com',
    clientPhone: '+380501112233',
    description:
      'Full kitchen renovation in a 72 m² Pechersk apartment: new layout, cabinets, stone worktops, and appliance swap.',
    startDate: d('2026-06-02'),
    estimatedEndDate: d('2026-10-17'),
    status: ProjectStatus.ACTIVE,
    totalEstimated: 18500,
    milestones: [
      {
        name: 'Strip-out and prep',
        description: 'Remove existing units, protect adjacent rooms, make good walls.',
        targetDate: d('2026-06-20'),
      },
      {
        name: 'Services and carcasses',
        description: 'Plumbing/electrical first fix and cabinet carcass install.',
        targetDate: d('2026-08-15'),
      },
      {
        name: 'Finishes and snagging',
        description: 'Worktops, splashback, appliances, and final snag list.',
        targetDate: d('2026-10-17'),
      },
    ],
    tasks: [
      {
        name: 'Demolition — remove old cabinets',
        description: 'Strip existing kitchen, cap services, cart debris.',
        milestone: 'Strip-out and prep',
        status: TaskStatus.COMPLETED,
        priority: TaskPriority.HIGH,
        dueDate: d('2026-06-12'),
        completedDate: d('2026-06-11'),
        price: 1800,
        amount: 1,
        notes: ['Completed a day early', 'Minimal plaster damage'],
        assigned: true,
      },
      {
        name: 'Wall make-good and primer',
        description: 'Patch plaster, prime all kitchen walls.',
        milestone: 'Strip-out and prep',
        status: TaskStatus.COMPLETED,
        priority: TaskPriority.MEDIUM,
        dueDate: d('2026-06-20'),
        completedDate: d('2026-06-19'),
        price: 45,
        amount: 28,
        unit: 'sq.m',
        assigned: true,
      },
      {
        name: 'First-fix plumbing and electrics',
        description: 'Relocate sink feed, add circuits for oven and island sockets.',
        milestone: 'Services and carcasses',
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.URGENT,
        dueDate: d('2026-08-01'),
        price: 3200,
        amount: 1,
        notes: ['Waiting on island socket confirmation'],
        assigned: true,
      },
      {
        name: 'Install cabinet carcasses',
        description: 'Hang wall units and set base cabinets to laser level.',
        milestone: 'Services and carcasses',
        status: TaskStatus.TODO,
        priority: TaskPriority.HIGH,
        dueDate: d('2026-08-15'),
        price: 95,
        amount: 14,
        unit: 'unit',
      },
      {
        name: 'Fit quartz worktops and splashback',
        description: 'Template, fabricate, and install 20 mm quartz.',
        milestone: 'Finishes and snagging',
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        dueDate: d('2026-09-28'),
        price: 220,
        amount: 12,
        unit: 'sq.m',
      },
    ],
    budgetItems: [
      {
        name: 'Skip hire and debris removal',
        category: BudgetCategory.OTHER,
        actualCost: 420,
        milestone: 'Strip-out and prep',
        notes: 'Two skips',
      },
      {
        name: 'Cabinet carcasses (supplier deposit)',
        category: BudgetCategory.MATERIALS,
        actualCost: 4100,
        milestone: 'Services and carcasses',
      },
      {
        name: 'Electrician — first fix',
        category: BudgetCategory.SUBCONTRACTORS,
        actualCost: 1450,
        milestone: 'Services and carcasses',
      },
      {
        name: 'Building permit amendment',
        category: BudgetCategory.PERMITS,
        actualCost: 180,
      },
    ],
  },
  {
    name: 'Bathroom Upgrade — Shevchenko House',
    clientName: 'Andriy Shevchenko',
    clientEmail: 'andriy.shevchenko@example.com',
    clientPhone: '+380673334455',
    description:
      'Master bathroom rebuild: walk-in shower, concealed cistern, underfloor heating, and large-format porcelain.',
    startDate: d('2026-03-10'),
    estimatedEndDate: d('2026-09-12'),
    status: ProjectStatus.ACTIVE,
    totalEstimated: 12400,
    milestones: [
      {
        name: 'Strip-out',
        description: 'Remove sanitaryware, tiles, and screed as needed.',
        targetDate: d('2026-03-22'),
      },
      {
        name: 'Waterproofing and tiling',
        description: 'Tanking, UFH, and wall/floor porcelain.',
        targetDate: d('2026-06-30'),
      },
      {
        name: 'Fit-out',
        description: 'Sanitaryware, glass, and commissioning.',
        targetDate: d('2026-09-12'),
      },
    ],
    tasks: [
      {
        name: 'Strip existing bathroom',
        description: 'Remove bath, vanity, tiles; protect hallway.',
        milestone: 'Strip-out',
        status: TaskStatus.COMPLETED,
        priority: TaskPriority.HIGH,
        dueDate: d('2026-03-18'),
        completedDate: d('2026-03-17'),
        price: 1100,
        amount: 1,
        assigned: true,
      },
      {
        name: 'Install UFH and tanking',
        description: 'Lay electric UFH mat and apply liquid tanking.',
        milestone: 'Waterproofing and tiling',
        status: TaskStatus.COMPLETED,
        priority: TaskPriority.URGENT,
        dueDate: d('2026-04-10'),
        completedDate: d('2026-04-12'),
        price: 2400,
        amount: 1,
        notes: ['Tanking inspection passed on second visit'],
        assigned: true,
      },
      {
        name: 'Lay porcelain tiles',
        description: '600×1200 porcelain on walls and floor with mitred external corners.',
        milestone: 'Waterproofing and tiling',
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.HIGH,
        dueDate: d('2026-07-04'),
        price: 85,
        amount: 22,
        unit: 'sq.m',
        assigned: true,
      },
      {
        name: 'Fit sanitaryware and shower glass',
        description: 'Install WC, vanity, rain shower, and 8 mm glass screen.',
        milestone: 'Fit-out',
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        dueDate: d('2026-09-05'),
        price: 1600,
        amount: 1,
      },
    ],
    budgetItems: [
      {
        name: 'Porcelain tile order',
        category: BudgetCategory.MATERIALS,
        actualCost: 1860,
        milestone: 'Waterproofing and tiling',
      },
      {
        name: 'UFH kit and thermostat',
        category: BudgetCategory.MATERIALS,
        actualCost: 540,
        milestone: 'Waterproofing and tiling',
      },
      {
        name: 'Tiler — labour to date',
        category: BudgetCategory.LABOR,
        actualCost: 2100,
        milestone: 'Waterproofing and tiling',
      },
      {
        name: 'Tile wet saw hire',
        category: BudgetCategory.EQUIPMENT,
        actualCost: 160,
        milestone: 'Waterproofing and tiling',
      },
    ],
  },
  {
    name: 'Living Room Refresh — Petrenko Flat',
    clientName: 'Maria Petrenko',
    clientEmail: 'maria.petrenko@example.com',
    clientPhone: '+380931234567',
    description:
      'Cosmetic refresh of a 28 m² living room: feature wall, new flooring, lighting, and built-in TV niche.',
    startDate: d('2026-10-05'),
    estimatedEndDate: d('2026-12-18'),
    status: ProjectStatus.PLANNING,
    totalEstimated: 6800,
    milestones: [
      {
        name: 'Design and procurement',
        description: 'Confirm finishes, order flooring, lights, and joinery.',
        targetDate: d('2026-10-24'),
      },
      {
        name: 'Install',
        description: 'Floor, lighting, paint, and TV niche.',
        targetDate: d('2026-12-18'),
      },
    ],
    tasks: [
      {
        name: 'Confirm finishes with client',
        description: 'Lock paint colour, flooring, and lighting schedule.',
        milestone: 'Design and procurement',
        status: TaskStatus.TODO,
        priority: TaskPriority.HIGH,
        dueDate: d('2026-10-12'),
        price: 250,
        amount: 1,
        assigned: true,
      },
      {
        name: 'Order flooring and LED profile',
        description: 'Place supplier orders with 3-week lead time.',
        milestone: 'Design and procurement',
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        dueDate: d('2026-10-20'),
        price: 0,
        amount: 1,
      },
      {
        name: 'Lay engineered oak and paint',
        description: 'Install 14 mm oak, paint walls, build TV niche.',
        milestone: 'Install',
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        dueDate: d('2026-12-10'),
        price: 70,
        amount: 28,
        unit: 'sq.m',
      },
    ],
    budgetItems: [
      {
        name: 'Design consultation',
        category: BudgetCategory.OTHER,
        actualCost: 250,
        milestone: 'Design and procurement',
      },
      {
        name: 'Contingency hold',
        category: BudgetCategory.CONTINGENCY,
        actualCost: 0,
        notes: 'Reserved 8% — not yet spent',
      },
    ],
  },
  {
    name: 'Office Fit-out — Horizon Studio',
    clientName: 'Horizon Studio LLC',
    clientEmail: 'ops@horizon-studio.example.com',
    clientPhone: '+380442001122',
    description:
      'Open-plan office fit-out on the third floor: partitions, lighting grid, kitchenette, and meeting room.',
    startDate: d('2026-01-13'),
    estimatedEndDate: d('2026-05-29'),
    actualEndDate: d('2026-05-22'),
    status: ProjectStatus.COMPLETED,
    totalEstimated: 31200,
    milestones: [
      {
        name: 'Partitions and ceilings',
        description: 'Metal stud partitions and suspended ceiling grid.',
        targetDate: d('2026-02-28'),
      },
      {
        name: 'MEP and lighting',
        description: 'Power, data, HVAC grilles, and lighting grid.',
        targetDate: d('2026-04-17'),
      },
      {
        name: 'Furniture and handover',
        description: 'Kitchenette, desks, and client snag close-out.',
        targetDate: d('2026-05-29'),
      },
    ],
    tasks: [
      {
        name: 'Build meeting-room partitions',
        description: '72 mm studs, 12.5 mm plasterboard, acoustic wool.',
        milestone: 'Partitions and ceilings',
        status: TaskStatus.COMPLETED,
        priority: TaskPriority.HIGH,
        dueDate: d('2026-02-20'),
        completedDate: d('2026-02-18'),
        price: 55,
        amount: 48,
        unit: 'sq.m',
        assigned: true,
      },
      {
        name: 'Install lighting and data',
        description: 'LED panels, floor boxes, and CAT6 to patch panel.',
        milestone: 'MEP and lighting',
        status: TaskStatus.COMPLETED,
        priority: TaskPriority.HIGH,
        dueDate: d('2026-04-10'),
        completedDate: d('2026-04-09'),
        price: 7800,
        amount: 1,
        assigned: true,
      },
      {
        name: 'Fit kitchenette and breakout',
        description: 'Base units, boiling tap, and compact dishwasher.',
        milestone: 'Furniture and handover',
        status: TaskStatus.COMPLETED,
        priority: TaskPriority.MEDIUM,
        dueDate: d('2026-05-08'),
        completedDate: d('2026-05-07'),
        price: 4200,
        amount: 1,
      },
      {
        name: 'Snagging and handover',
        description: 'Walk-through, punch list, and keys.',
        milestone: 'Furniture and handover',
        status: TaskStatus.COMPLETED,
        priority: TaskPriority.LOW,
        dueDate: d('2026-05-22'),
        completedDate: d('2026-05-22'),
        price: 600,
        amount: 1,
        notes: ['Handed over three days early'],
        assigned: true,
      },
    ],
    budgetItems: [
      {
        name: 'Plasterboard and studs',
        category: BudgetCategory.MATERIALS,
        actualCost: 2150,
        milestone: 'Partitions and ceilings',
      },
      {
        name: 'Electrician package',
        category: BudgetCategory.SUBCONTRACTORS,
        actualCost: 6400,
        milestone: 'MEP and lighting',
      },
      {
        name: 'Kitchenette appliances',
        category: BudgetCategory.MATERIALS,
        actualCost: 980,
        milestone: 'Furniture and handover',
      },
      {
        name: 'Occupancy permit fee',
        category: BudgetCategory.PERMITS,
        actualCost: 320,
      },
      {
        name: 'Scaffold tower hire',
        category: BudgetCategory.EQUIPMENT,
        actualCost: 410,
        milestone: 'Partitions and ceilings',
      },
    ],
  },
  {
    name: 'House Extension — Melnyk Residence',
    clientName: 'Ihor Melnyk',
    clientEmail: 'ihor.melnyk@example.com',
    clientPhone: '+380504445566',
    description:
      'Single-storey rear extension (32 m²) with bifold doors. Paused pending structural engineer revision of steel beam spec.',
    startDate: d('2026-04-07'),
    estimatedEndDate: d('2026-11-20'),
    status: ProjectStatus.ON_HOLD,
    totalEstimated: 42800,
    milestones: [
      {
        name: 'Foundations',
        description: 'Excavate, pour strip foundations, and DPC.',
        targetDate: d('2026-05-15'),
      },
      {
        name: 'Structure',
        description: 'Blockwork, steel beam, and roof carcass.',
        targetDate: d('2026-08-28'),
      },
      {
        name: 'Envelope and internals',
        description: 'Windows, insulation, plaster, and first-fix.',
        targetDate: d('2026-11-20'),
      },
    ],
    tasks: [
      {
        name: 'Excavate and pour foundations',
        description: 'Strip foundations to engineer drawing REV-A.',
        milestone: 'Foundations',
        status: TaskStatus.COMPLETED,
        priority: TaskPriority.HIGH,
        dueDate: d('2026-05-08'),
        completedDate: d('2026-05-10'),
        price: 8900,
        amount: 1,
        notes: ['Poured in two lifts due to rain'],
        assigned: true,
      },
      {
        name: 'Build blockwork to plate',
        description: '100 mm inner / 100 mm outer leaf with 150 mm cavity.',
        milestone: 'Structure',
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.HIGH,
        dueDate: d('2026-07-31'),
        price: 120,
        amount: 42,
        unit: 'sq.m',
        assigned: true,
      },
      {
        name: 'Install RSJ over opening',
        description: 'Crane in and pad-stone the new steel beam.',
        milestone: 'Structure',
        status: TaskStatus.BLOCKED,
        priority: TaskPriority.URGENT,
        dueDate: d('2026-08-14'),
        price: 3600,
        amount: 1,
        notes: ['Blocked: waiting on revised steel spec from engineer'],
      },
      {
        name: 'Fit bifold doors',
        description: 'Install 4.2 m aluminium bifolds once opening is true.',
        milestone: 'Envelope and internals',
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        dueDate: d('2026-10-30'),
        price: 5400,
        amount: 1,
      },
    ],
    budgetItems: [
      {
        name: 'Concrete and rebar',
        category: BudgetCategory.MATERIALS,
        actualCost: 3100,
        milestone: 'Foundations',
      },
      {
        name: 'Mini-digger hire',
        category: BudgetCategory.EQUIPMENT,
        actualCost: 780,
        milestone: 'Foundations',
      },
      {
        name: 'Blockwork labour to date',
        category: BudgetCategory.LABOR,
        actualCost: 2650,
        milestone: 'Structure',
      },
      {
        name: 'Structural engineer revision',
        category: BudgetCategory.OTHER,
        actualCost: 450,
        notes: 'Cause of hold — beam spec change',
      },
      {
        name: 'Building control fees',
        category: BudgetCategory.PERMITS,
        actualCost: 620,
      },
    ],
  },
];

export async function seedRomanDemoData(dataSource: DataSource): Promise<void> {
  const userRepository = dataSource.getRepository(User);
  const user = await userRepository.findOne({ where: { email: TARGET_EMAIL } });

  if (!user) {
    throw new Error(
      `User ${TARGET_EMAIL} was not found. Log in once so the account is created, then re-run the seed.`
    );
  }

  const projectService = new ProjectService();
  const existing = await projectService.listProjects({ ownerId: user.id });
  const alreadySeeded = DEMO_PROJECTS.some((demo) =>
    existing.some((project) => project.name === demo.name)
  );

  if (alreadySeeded) {
    console.log(`Demo projects for ${TARGET_EMAIL} already exist. Skipping.`);
    return;
  }

  const milestoneService = new MilestoneService();
  const taskService = new TaskService();
  const budgetService = new BudgetService();

  console.log(`Seeding demo data for ${TARGET_EMAIL} (${user.id})...`);

  for (const spec of DEMO_PROJECTS) {
    const project = await projectService.createProject({
      name: spec.name,
      clientName: spec.clientName,
      clientEmail: spec.clientEmail,
      clientPhone: spec.clientPhone,
      description: spec.description,
      startDate: spec.startDate,
      estimatedEndDate: spec.estimatedEndDate,
      ownerId: user.id,
      status: spec.status,
    });

    if (spec.actualEndDate) {
      await projectService.updateProject(project.id, { actualEndDate: spec.actualEndDate });
    }

    const milestonesByName = new Map<string, string>();
    for (const [index, milestoneSpec] of spec.milestones.entries()) {
      const milestone = await milestoneService.createMilestone({
        projectId: project.id,
        name: milestoneSpec.name,
        description: milestoneSpec.description,
        targetDate: milestoneSpec.targetDate,
        orderIndex: index,
        status: milestoneSpec.status,
      });
      milestonesByName.set(milestone.name, milestone.id);
    }

    for (const taskSpec of spec.tasks) {
      const milestoneId = milestonesByName.get(taskSpec.milestone);
      if (!milestoneId) {
        throw new Error(`Unknown milestone "${taskSpec.milestone}" on ${spec.name}`);
      }

      const task = await taskService.createTask({
        projectId: project.id,
        milestoneId,
        name: taskSpec.name,
        description: taskSpec.description,
        status: TaskStatus.TODO,
        priority: taskSpec.priority,
        dueDate: taskSpec.dueDate,
        price: taskSpec.price,
        amount: taskSpec.amount,
        unit: taskSpec.unit,
        assignedTo: taskSpec.assigned ? user.id : undefined,
      });

      if (taskSpec.status !== TaskStatus.TODO) {
        await taskService.updateTask(task.id, { status: taskSpec.status });
      }

      if (taskSpec.completedDate || taskSpec.notes?.length) {
        const taskRepo = dataSource.getRepository(Task);
        await taskRepo.update(task.id, {
          ...(taskSpec.completedDate ? { completedDate: taskSpec.completedDate } : {}),
          ...(taskSpec.notes?.length ? { notes: taskSpec.notes } : {}),
        });
      }
    }

    const budget = await budgetService.createBudget(project.id, {
      totalEstimated: spec.totalEstimated,
    });

    for (const item of spec.budgetItems) {
      await budgetService.addBudgetItem(budget.id, {
        name: item.name,
        category: item.category,
        actualCost: item.actualCost,
        notes: item.notes,
        milestoneId: item.milestone ? milestonesByName.get(item.milestone) : undefined,
      });
    }

    console.log(`  ✓ ${spec.name} (${spec.status})`);
  }

  console.log(
    `Seeded ${DEMO_PROJECTS.length} projects, ${DEMO_PROJECTS.reduce((n, p) => n + p.tasks.length, 0)} tasks for ${TARGET_EMAIL}.`
  );
}
