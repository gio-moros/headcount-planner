export type Day = string;
export type Size = 'XS' | 'S' | 'M' | 'L' | 'XL';
export type MemberRole = 'owner' | 'editor' | 'viewer';
export type CostCategory =
  | 'Salary'
  | 'Bonus'
  | 'Employer contributions'
  | 'Benefits'
  | 'Contractors'
  | 'Recruiting'
  | 'Equipment'
  | 'Software'
  | 'Other';
export interface Team {
  id: string;
  name: string;
  description: string;
  color: string;
  code?: string;
  departmentId?: string | null;
  availability: number;
  archived: boolean;
}
export interface RoleDefault {
  id: string;
  name: string;
  level: string;
  annualSalary: number | null;
  currency: string;
}
export interface Position {
  id: string;
  teamId: string;
  name: string;
  role: string;
  level: string;
  kind: 'employee' | 'contractor';
  status: 'current' | 'planned' | 'proposal';
  hiringStage?: 'approved' | 'recruiting' | 'offer' | 'accepted';
  fte: number;
  startDate: Day;
  endDate: Day | null;
  currency: string;
  annualSalary: number | null;
  bonusPercent: number;
  employerPercent: number;
  annualBenefits: number;
  contractorMode: 'hourly' | 'monthly';
  hourlyRate: number | null;
  paidHoursPerWeek: number;
  monthlyFee: number | null;
  recruitingCost: number;
  equipmentCost: number;
  rampDays: number;
}
export interface PositionChange {
  id: string;
  positionId: string;
  effectiveDate: Day;
  teamId?: string;
  annualSalary?: number;
  bonusPercent?: number;
  employerPercent?: number;
  annualBenefits?: number;
  contractorMode?: Position['contractorMode'];
  hourlyRate?: number;
  paidHoursPerWeek?: number;
  monthlyFee?: number;
  currency?: string;
  fte?: number;
}
export interface Project {
  id: string;
  name: string;
  description: string;
  startDate: Day;
  deadline: Day;
  priority: number;
  archived: boolean;
  primaryTeamId?: string | null;
  engineeringOwner?: string;
  productOwner?: string;
  initiativeId?: string | null;
  businessUnitId?: string | null;
  themeId?: string | null;
  budgetUSD?: number | null;
}
export interface Estimate {
  id: string;
  projectId: string;
  teamId: string;
  size: Size | 'custom';
  personWeeks: number;
  allocationMode?: 'automatic' | 'manual';
  deliverable?: string;
  optimistic?: number;
  pessimistic?: number;
  requiredRole?: string;
  reviewedDate?: Day;
}
export interface Milestone {
  id: string;
  projectId: string;
  name: string;
  description: string;
  owner: string;
  teamId: string | null;
  effortPercent: number;
  targetDate: Day;
  status: 'planned' | 'in_progress' | 'blocked' | 'complete';
  completedDate: Day | null;
}
export interface MilestoneTeamForecast {
  milestoneId: string;
  projectId: string;
  teamId: string;
  requiredPersonWeeks: number;
  forecastDate: Day | null;
  targetDate: Day;
  onTime: boolean | null;
}
export interface MilestoneForecast {
  milestoneId: string;
  projectId: string;
  targetDate: Day;
  forecastDate: Day | null;
  onTime: boolean | null;
  state: 'forecast' | 'complete' | 'blocked' | 'unsized' | 'archived';
  teams: MilestoneTeamForecast[];
}
export interface ResourceAllocation {
  id: string;
  projectId: string;
  teamId: string;
  positionId: string;
  fraction: number;
  startDate: Day;
  endDate: Day | null;
}
export interface Department {
  id: string;
  name: string;
  owner: string;
}
export interface Initiative {
  id: string;
  name: string;
  owner: string;
}
export interface BusinessUnit {
  id: string;
  name: string;
  owner: string;
}
export interface ProjectTheme {
  id: string;
  name: string;
  description: string;
}
export interface PortfolioView {
  id: string;
  name: string;
  departmentId: string | null;
  initiativeId: string | null;
  businessUnitId?: string | null;
  themeId?: string | null;
}
export interface TeamAvailability {
  id: string;
  teamId: string;
  month: string;
  availability: number;
  note: string;
}
export interface CapacityException {
  id: string;
  positionId: string;
  startDate: Day;
  endDate: Day;
  factor: number;
  reason: string;
}
export interface Dependency {
  id: string;
  projectId: string;
  teamId: string;
  predecessorProjectId: string;
  predecessorTeamId: string | null;
  predecessorMilestoneId: string | null;
  lagDays: number;
}
export interface ProgressUpdate {
  id: string;
  estimateId: string;
  date: Day;
  previous: number;
  remaining: number;
  note: string;
}
export interface PlanBaseline {
  id: string;
  name: string;
  capturedDate: Day;
  engineVersion: string;
  projects: { projectId: string; deadline: Day; completionDate: Day | null; effort: number }[];
}
export interface Expense {
  id: string;
  projectId?: string | null;
  name: string;
  teamId: string | null;
  category: CostCategory;
  amount: number;
  currency: string;
  cadence: 'monthly' | 'once';
  startDate: Day;
  endDate: Day | null;
}
export interface Assumptions {
  startDate: Day;
  statusDate?: Day;
  horizonMonths: number;
  sizing: Record<Size, number>;
  hiringLeadDays: number;
  rampDays: number;
  confirmed: boolean;
  fx: Record<string, Record<string, number>>;
  roleDefaults: RoleDefault[];
}
export interface ScenarioInputs {
  businessUnits?: BusinessUnit[];
  projectThemes?: ProjectTheme[];
  departments?: Department[];
  initiatives?: Initiative[];
  portfolioViews?: PortfolioView[];
  teamAvailability?: TeamAvailability[];
  capacityExceptions?: CapacityException[];
  dependencies?: Dependency[];
  progressUpdates?: ProgressUpdate[];
  baselines?: PlanBaseline[];
  teams: Team[];
  positions: Position[];
  changes: PositionChange[];
  projects: Project[];
  estimates: Estimate[];
  allocations?: ResourceAllocation[];
  milestones?: Milestone[];
  expenses: Expense[];
  assumptions: Assumptions;
}
export interface Scenario {
  id: string;
  workspaceId: string;
  name: string;
  kind: 'plan' | 'snapshot';
  snapshotEngineVersion?: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
  inputs: ScenarioInputs;
}
export interface Workspace {
  id: string;
  name: string;
  role: MemberRole;
}
export interface WorkspaceMember {
  userId: string;
  email: string;
  role: MemberRole;
}
export interface Invitation {
  id: string;
  email: string;
  role: 'editor' | 'viewer';
  createdAt: string;
}
export interface AuditEntry {
  id: string;
  scenarioId: string | null;
  action: string;
  actor: string;
  at: string;
  revision: number | null;
}
export interface CapacityMonth {
  month: string;
  teamId: string;
  headcount: number;
  fte: number;
  personWeeks: number;
  usedPersonWeeks: number;
}
export interface Delivery {
  projectId: string;
  teamId: string;
  effort: number;
  remaining: number;
  completionDate: Day | null;
  deadline: Day;
  onTime: boolean | null;
}
export interface StaffingGap {
  teamId: string;
  additionalFte: number | null;
  roundedHires: number | null;
  earliestStart: Day;
  feasible: boolean;
  reason?: string;
}
export interface CostLine {
  sourceType: 'position' | 'expense';
  month: string;
  teamId: string | null;
  sourceId: string;
  category: CostCategory;
  sourceAmount: number | null;
  currency: string;
  usd: number | null;
}
export interface MonthlyCost {
  month: string;
  total: number;
  cumulative: number;
  complete: boolean;
  headcount: number;
  fte: number;
  categories: Partial<Record<CostCategory, number>>;
}
export interface ForecastWarning {
  code: string;
  message: string;
  sourceId?: string;
}
export interface Forecast {
  version: string;
  capacity: CapacityMonth[];
  delivery: Delivery[];
  staffingGaps: StaffingGap[];
  monthlyCosts: MonthlyCost[];
  costLines: CostLine[];
  warnings: ForecastWarning[];
  resourceCapacity: ResourceCapacityMonth[];
  resourceUsage: ResourceUsageMonth[];
  milestones: MilestoneForecast[];
}
export interface ResourceCapacityMonth {
  paidPersonWeeks?: number;
  month: string;
  teamId: string;
  positionId: string;
  personWeeks: number;
}
export interface ResourceUsageMonth extends ResourceCapacityMonth {
  projectId: string;
}
export const COST_CATEGORIES: CostCategory[] = [
  'Salary',
  'Bonus',
  'Employer contributions',
  'Benefits',
  'Contractors',
  'Recruiting',
  'Equipment',
  'Software',
  'Other',
];
export const SIZES: Size[] = ['XS', 'S', 'M', 'L', 'XL'];
