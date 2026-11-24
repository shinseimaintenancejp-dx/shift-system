import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, isSuperAdmin } from '@/lib/auth';
import { DEFAULT_OVERTIME_RULES, OvertimeConfig } from '@/lib/overtime-engine';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: '認証が必要です。' }, { status: 401 });
  }

  const row = await prisma.systemConfig.findUnique({
    where: { key: 'overtime_rules' },
  });

  let config: OvertimeConfig = DEFAULT_OVERTIME_RULES;
  if (row?.valueJson) {
    try {
      config = { ...DEFAULT_OVERTIME_RULES, ...JSON.parse(row.valueJson) };
    } catch {
      config = DEFAULT_OVERTIME_RULES;
    }
  }

  return NextResponse.json({ config });
}

export async function PUT(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!isSuperAdmin(user)) {
      return NextResponse.json(
        { error: '労務設定の変更は最高管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as Partial<OvertimeConfig>;
    const merged: OvertimeConfig = {
      ...DEFAULT_OVERTIME_RULES,
      weeklyStandardHours: Number(body.weeklyStandardHours ?? 40),
      standardDays7h: Number(body.standardDays7h ?? 5),
      standardDays5h: Number(body.standardDays5h ?? 1),
      maxWeeklyWorkDays: Number(body.maxWeeklyWorkDays ?? 6),
      strictWeeklyPatternWarning: Boolean(
        body.strictWeeklyPatternWarning ?? true
      ),
      weeklyHeavyOvertimeHours: Number(body.weeklyHeavyOvertimeHours ?? 15),
      monthlyWarningOvertimeHours: Number(
        body.monthlyWarningOvertimeHours ?? 35
      ),
      monthlyLimitOvertimeHours: Number(body.monthlyLimitOvertimeHours ?? 45),
      monthlySpecialCapHours: Number(body.monthlySpecialCapHours ?? 100),
      multiMonthAvgLimitHours: Number(body.multiMonthAvgLimitHours ?? 80),
      yearlyWarningOvertimeHours: Number(
        body.yearlyWarningOvertimeHours ?? 300
      ),
      yearlyLimitOvertimeHours: Number(body.yearlyLimitOvertimeHours ?? 360),
      daily8hWarningEnabled: Boolean(body.daily8hWarningEnabled ?? false),
      minTransitMinutes: Number(body.minTransitMinutes ?? 30),
      staleEditorDays: Math.max(
        1,
        Math.min(30, Math.round(Number(body.staleEditorDays ?? 2)) || 2)
      ),
      autoRemoveEditorDays: Math.max(
        1,
        Math.min(90, Math.round(Number(body.autoRemoveEditorDays ?? 7)) || 7)
      ),
    };

    if (merged.autoRemoveEditorDays < merged.staleEditorDays) {
      return NextResponse.json(
        {
          error:
            '「自動解除までの日数」は「放置と判定する日数」以上に設定してください。',
        },
        { status: 400 }
      );
    }

    await prisma.systemConfig.upsert({
      where: { key: 'overtime_rules' },
      update: { valueJson: JSON.stringify(merged) },
      create: {
        key: 'overtime_rules',
        valueJson: JSON.stringify(merged),
      },
    });

    return NextResponse.json({ config: merged });
  } catch (err) {
    console.error('Settings PUT error:', err);
    return NextResponse.json(
      { error: '設定の保存中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
