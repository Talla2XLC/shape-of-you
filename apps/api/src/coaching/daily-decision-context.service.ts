import { createHash } from "node:crypto";
import { ConnectedProviderDataService } from "../connected-provider-data/connected-provider-data.service.js";
import { Inject, Injectable, Optional } from "@nestjs/common";

import type { DailyDecisionContextResult, DailyDecisionPhysicalGoals } from "@shape-of-you/contracts";

import { legacyAdaptiveRules } from "../domain/coaching-settings.js";
import { DailyAssessmentEvidenceChangedError } from "../domain/errors.js";
import { PhysicalGoalService } from "../physical-goals/physical-goal.service.js";
import { TrainingService } from "../training/training.service.js";
import { CurrentRecoveryContextService } from "./current-recovery-context.service.js";
import { DailyAssessmentService } from "./daily-assessment.service.js";
import { CoachingService } from "./coaching.service.js";
import { shiftLocalDate } from "../progress-overview/progress-data-coverage.policy.js";

/** Composes current owner facts for Coach without exporting the legacy API decision. */
@Injectable()
export class DailyDecisionContextService {
  public constructor(
    @Inject(DailyAssessmentService) private readonly dailyAssessment: DailyAssessmentService,
    @Inject(CurrentRecoveryContextService) private readonly currentRecovery: CurrentRecoveryContextService,
    @Inject(TrainingService) private readonly training: TrainingService,
    @Inject(CoachingService) private readonly coaching: CoachingService,
    @Inject(PhysicalGoalService) private readonly goals: PhysicalGoalService,
    @Optional() @Inject(ConnectedProviderDataService) private readonly connectedData: ConnectedProviderDataService | null = null
  ) {}

  /** Reads one consistent Person-local fact set and retains timezone failure as a typed result. */
  public async read(): Promise<DailyDecisionContextResult> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const assessment = await this.dailyAssessment.readDecisionFacts();
      if (assessment.state === "timezone_required") {
        const [settings, physicalGoals] = await Promise.all([this.coaching.readSettings(), this.readGoals()]);
        return { ...assessment, adaptiveCoachingRules: legacyAdaptiveRules(settings), coachingSettings: settings, physicalGoals };
      }
      const fromDate = shiftLocalDate(assessment.localDate, -6);
      const fitnessRange = { fromDate, toDate: assessment.localDate };
      const connected = this.connectedData?.isConfigured() ? this.connectedData : null;
      const [recovery, training, settings, physicalGoals, nutrition, fitness] = await Promise.all([
        this.currentRecovery.read(),
        this.training.getTrainingContext({ localDate: assessment.localDate, historyLimit: 20 }),
        this.coaching.readSettings(),
        this.readGoals(),
        connected?.nutrition(assessment.localDate),
        connected?.fitness(fitnessRange)
      ]);
      const connectedNutritionDay = nutrition?.item ?? null;
      const connectedDailyFitness = training.connectedDailyFitness ?? [];
      const fitnessDays = fitness?.items ?? [];
      const fitnessIds = JSON.stringify(fitnessDays.map(item => item.id).sort());
      const goalIds = goalVersionIds(physicalGoals);
      const [verified, verifiedSettings, verifiedGoals, verifiedNutrition, verifiedFitness] = await Promise.all([
        this.dailyAssessment.readDecisionFacts(),
        this.coaching.readSettings(),
        this.readGoals(),
        connected?.nutrition(assessment.localDate),
        connected?.fitness(fitnessRange)
      ]);
      if (connected && (
        verifiedNutrition?.item?.id !== nutrition?.item?.id ||
        JSON.stringify(verifiedFitness?.items.map(item => item.id).sort()) !== fitnessIds ||
        JSON.stringify(fitnessDays.filter(item => item.localDate === assessment.localDate).map(item => item.id).sort()) !==
          JSON.stringify(connectedDailyFitness.map(item => item.id).sort())
      )) continue;
      if (
        verifiedSettings.revision !== settings.revision ||
        goalVersionIds(verifiedGoals) !== goalIds ||
        recovery.state !== "available" ||
        recovery.localDate !== assessment.localDate || recovery.timezone !== assessment.timezone ||
        verified.state !== "available" || verified.localDate !== assessment.localDate ||
        verified.timezone !== assessment.timezone ||
        verified.evidenceChecksum !== assessment.evidenceChecksum ||
        (training.status === "active" ? training.program.activeVersionId : null) !==
          assessment.activeTrainingProgramVersionId ||
        JSON.stringify(training.nextStep) !== JSON.stringify(assessment.trainingNextStep)
      ) continue;
      const recentActivityEvidence = Array.from({ length: 7 }, (_, index) => {
        const localDate = shiftLocalDate(fromDate, index);
        const moderateValues = new Set(fitnessDays.filter(item =>
          item.localDate === localDate && item.provider === "garmin_personal" && item.values.moderateMinutes !== null
        ).map(item => item.values.moderateMinutes));
        return {
          localDate,
          moderateMinutes: moderateValues.size === 1 ? ([...moderateValues][0] ?? null) : null,
          trainingLoad: assessment.recentTrainingLoads.get(localDate) ?? null
        };
      });
      return {
        state: "available",
        policyVersion: "daily-decision-context-v1",
        localDate: assessment.localDate,
        timezone: assessment.timezone,
        evidenceChecksum: createHash("sha256").update(JSON.stringify([
          assessment.evidenceChecksum, connectedNutritionDay?.id ?? null, fitnessIds, settings.revision, goalIds, recentActivityEvidence
        ])).digest("hex"),
        adaptiveCoachingRules: legacyAdaptiveRules(settings),
        coachingSettings: settings,
        physicalGoals,
        recentActivityEvidence,
        contextNotes: assessment.contextNotes,
        historicalRecovery: assessment.historicalRecovery,
        recentGarminActivities: assessment.recentGarminActivities,
        recentTrainingActivity: assessment.recentTrainingActivity,
        ...(connectedNutritionDay ? { connectedNutritionDay } : {}),
        ...(connectedDailyFitness.length ? { connectedDailyFitness } : {}),
        facts: assessment.facts,
        recovery,
        training: {
          activeProgramVersionId: assessment.activeTrainingProgramVersionId,
          nextStep: training.nextStep
        }
      };
    }
    throw new DailyAssessmentEvidenceChangedError();
  }

  private async readGoals(): Promise<DailyDecisionPhysicalGoals> {
    try {
      const { items } = await this.goals.list({ status: "active" });
      return {
        state: "available",
        items: items.flatMap(({ currentVersion }) => {
          if (!currentVersion) return [];
          const { goalId, id, intent, criteria, effectiveFrom, targetDate } = currentVersion;
          return [{ goalId, id, intent, criteria, effectiveFrom, targetDate }];
        })
      };
    } catch {
      return { state: "unavailable" };
    }
  }
}

function goalVersionIds(goals: DailyDecisionPhysicalGoals): string | null {
  return goals.state === "available" ? JSON.stringify(goals.items.map(goal => goal.id).sort()) : null;
}
