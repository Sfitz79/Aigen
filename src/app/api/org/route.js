import { NextResponse } from 'next/server';
import {
  orgChart, addDepartment, addMember, promoteMember,
  assignTask, setTaskStatus, reviewMember, seedDefaultOrg,
  resetOrg, readOrg,
} from '@/lib/orgHierarchy.js';
import { deptStandup } from '@/lib/workforce.js';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const raw = searchParams.get('raw') === '1' || searchParams.get('raw') === 'true';
  if (searchParams.get('standup') === '1' || searchParams.get('standup') === 'true') {
    const standup = deptStandup();
    return NextResponse.json({ ok: true, ...standup });
  }
  const chart = orgChart();
  return NextResponse.json(raw ? { ok: true, raw: readOrg(), chart } : { ok: true, ...chart });
}

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || '');
    let result;
    const resolve = (name) => {
      const org = readOrg();
      const member = org.members.find((m) => m.name.toLowerCase() === String(name || '').toLowerCase());
      if (!member) throw new Error(`Member "${name}" not found.`);
      return member;
    };

    switch (action) {
      case 'seed':
        result = seedDefaultOrg();
        break;
      case 'reset':
        result = resetOrg();
        break;
      case 'create_department': {
        const created = addDepartment({
          name: String(body?.name || ''),
          mandate: String(body?.mandate || ''),
          note: String(body?.note || ''),
          headName: body?.headName ? String(body.headName) : null,
        });
        result = {
          department: created.department,
          head: created.head || readOrg().members.find((m) => m.id === created.department.headId) || null,
        };
        break;
      }
      case 'hire': {
        const dept = body?.department ? readOrg().departments.find((d) => d.name.toLowerCase() === String(body.department).toLowerCase()) : null;
        if (body?.department && !dept) throw new Error(`Department "${body.department}" not found.`);
        result = {
          member: addMember({
            name: String(body?.name || ''),
            level: String(body?.level || 'worker'),
            deptId: dept ? dept.id : null,
            role: String(body?.role || ''),
            focus: String(body?.focus || ''),
            reportsTo: body?.reportsTo || null,
            agentFile: String(body?.agentFile || ''),
          }),
        };
        break;
      }
      case 'promote': {
        const member = resolve(body?.member);
        result = promoteMember(member.id, String(body?.level || 'manager'));
        break;
      }
      case 'delegate': {
        const assignee = resolve(body?.to);
        const dept = body?.department ? readOrg().departments.find((d) => d.name.toLowerCase() === String(body.department).toLowerCase()) : null;
        result = {
          task: assignTask({
            title: String(body?.task || ''),
            deptId: dept ? dept.id : assignee.deptId,
            assigneeId: assignee.id,
            assignedBy: 'owner',
            priority: String(body?.priority || 'medium'),
            goalId: String(body?.goalId || ''),
            notes: String(body?.notes || ''),
          }),
        };
        break;
      }
      case 'complete_task': {
        const org = readOrg();
        const task = org.tasks.find((t) => t.id === String(body?.task || '') || t.title.toLowerCase() === String(body?.task || '').toLowerCase());
        if (!task) throw new Error(`Task "${body?.task}" not found.`);
        result = {
          task: setTaskStatus(task.id, 'done', { result: String(body?.result || ''), notes: String(body?.notes || '') }),
        };
        break;
      }
      case 'review_team': {
        const member = resolve(body?.member);
        result = {
          review: reviewMember({
            memberId: member.id,
            by: 'owner',
            rating: body?.rating == null || body?.rating === '' ? null : Number(body.rating),
            notes: String(body?.notes || ''),
          }),
        };
        break;
      }
      default:
        return NextResponse.json(
          { ok: false, error: `Unknown action "${action}". Valid: reset, seed, create_department, hire, promote, delegate, complete_task, review_team.` },
          { status: 400 }
        );
    }

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}