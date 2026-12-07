const TRAINING_SQUADS = [
  ['pwar', 'assassin', 'firemage', 'hpal', 'markhunter'],
  ['warrior', 'bdruid', 'discpriest', 'frostmage', 'retpal'],
];
const RECEIVE_SECONDS = 6;
const FIRST_ORDER = '2队 防守 马厩';

export function setupCommanderTraining(sim) {
  for (const cls of TRAINING_SQUADS.flat()) sim.add('p', CLASSES[cls].role, 'steady', null, cls);
  sim.cmdThinkT.p = 0;
  sim.step(1 / 60);

  const stable = sim.nodes.find(node => node.id === 'st').i;
  const smithy = sim.nodes.find(node => node.id === 'bs').i;
  const farm = sim.nodes.find(node => node.id === 'farm').i;
  const isOrder = (order, verb, node) => order?.verb === verb && order.node === node;
  let squadOrder, personalOrder, memberId, pending;
  let running = false;
  const steps = [
    { title: '托管开启时下令', focus: '#pc-send', channel: 'text', prompt: FIRST_ORDER,
      hint: `保持托管开启，点「下达」发送「${FIRST_ORDER}」。AI 继续调度其余部队。`,
      accepts: (_action, order) => {
        if (!sim.delegate || !isOrder(order, 'defend', stable)) return false;
        const members = sim.raidFor('p').squads[1];
        return order.units.length === members.length && order.units.every(id => members.includes(id));
      } },
    { title: '关闭指挥托管', focus: '#pc-delegate', channel: 'delegate',
      hint: '回执列出了接令小队的职业与人数。点「指挥托管」使其关闭，以启用常用话术。',
      accepts: () => !sim.delegate },
    { title: '使用快捷话术', focus: '#raid-callouts', channel: 'callout',
      hint: '点「盗贼偷农场」，查看真实的命令回执。',
      accepts: (_action, order) => isOrder(order, 'steal', farm) },
    { title: '给整队下令', focus: '.raid-grp[data-g="0"]', channel: 'squad',
      keyboard: '右键 1 队标题，选择「突击」和「铁匠铺」。',
      touch: '点 1 队标题，选择「突击」和「铁匠铺」。',
      accepts: (action, order) => action.squad === 0 && isOrder(order, 'assault', smithy),
      received: ({ order }) => { squadOrder = order; } },
    { title: '用个人令覆盖队伍令', channel: 'unit',
      keyboard: '查看 1 队的指令标签。右键其中一位队员的头像，选择「防守」和「马厩」。',
      touch: '查看 1 队的指令标签。点其中一位队员的头像，选择「防守」和「马厩」。',
      accepts: (action, order) => sim.raidFor('p').where[action.unitId] === 0 && isOrder(order, 'defend', stable),
      received: ({ action, order }) => { memberId = action.unitId; personalOrder = order; } },
    { title: '撤销个人令', channel: 'cancel-unit',
      keyboard: '右键带「单」标记的队员，选择「取消个人指令」，让他回到原队伍令。',
      touch: '点带「单」标记的队员，选择「取消个人指令」，让他回到原队伍令。',
      accepts: action => action.unitId === memberId && action.result.follow && sim.unitById(memberId)?.order === squadOrder },
    { title: '撤销整队令', channel: 'cancel-squad',
      keyboard: '查看已跟随原队伍令的回执。右键 1 队标题，选择「取消队伍指令」。',
      touch: '查看已跟随原队伍令的回执。点 1 队标题，选择「取消队伍指令」。',
      accepts: action => action.squad === 0 && !sim.raidOrderOf('p', 0) && squadOrder?.status === 'done' },
  ];
  const squadStep = steps.findIndex(step => step.channel === 'squad');
  const personalStep = steps.findIndex(step => step.channel === 'unit');

  return { steps, commander: {
    message: '',
    cameraUnitIds: null,
    record(exercise, action) {
      if (!exercise.step) return;
      if (action.result?.ok === false) {
        if (!pending) this.message = '请查看「玩家指挥」中的回执，再按提示重试。';
        return;
      }
      if (action.result?.order || action.result?.calls?.some(call => call.order)) running = true;
      const order = action.channel === 'callout'
        ? action.result.calls.find(call => call.ok && isOrder(call.order, 'steal', farm))?.order
        : action.result?.order;
      if (action.channel !== exercise.step.channel || !exercise.step.accepts(action, order)) {
        if (!pending) this.message = exercise.stepIndex === 0 && !sim.delegate
          ? '请开启指挥托管，再按提示下达文字指令。' : '请按当前步骤操作，实际回执见「玩家指挥」。';
        return;
      }
      // 这两条练习指令留到玩家亲自撤销，给阅读提示和观察行军留出时间。
      if (action.channel === 'squad') {
        sim.raidOrderOf('p', action.squad).until = order.until = Infinity;
        order.releaseOnAchievement = false;
      } else if (action.channel === 'unit') {
        sim.raidUnitOrderOf('p', action.unitId).until = order.until = Infinity;
      }
      pending = { action, order, deadline: sim.t + RECEIVE_SECONDS };
      this.message = order ? '已下达，等待队员接令…' : '';
    },

    update(exercise, dt, stepSimulation) {
      if (running) stepSimulation(sim, dt);
      if (!exercise.step) return false;
      if (pending) {
        const { order, action, deadline } = pending;
        const received = order?.status === 'active' ? order.units.filter(id => sim.unitById(id)?.order === order).length : 0;
        const achieved = order?.status === 'done' && order.achieved && order.units.some(id => order.arrived[id]);
        if (!order || received || achieved) {
          const resumedOrder = action.channel === 'cancel-unit' ? sim.unitById(action.unitId)?.order : null;
          this.cameraUnitIds = (order ?? resumedOrder)?.units.slice() ?? this.cameraUnitIds;
          exercise.step.received?.(pending);
          exercise.stepIndex++;
          pending = null;
          this.message = achieved ? '命令目标已达成。' : order ? `已有 ${received} 人接令。` : action.result?.message || '';
          return true;
        }
        if (sim.t >= deadline || order.status === 'done' || order.status === 'expired') {
          pending = null;
          this.message = '本条命令未接令，请查看回执并重试。';
        }
      }

      if (exercise.stepIndex > squadStep && (squadOrder?.status !== 'active'
          || sim.raidOrderOf('p', 0)?.orderId !== squadOrder.id)) {
        exercise.stepIndex = squadStep;
        pending = null;
        this.message = '原队伍令已失效，请重新给 1 队下令。';
        return true;
      }
      if (exercise.step.channel === 'cancel-unit' && sim.raidUnitOrderOf('p', memberId)?.orderId !== personalOrder.id) {
        exercise.stepIndex = personalStep;
        pending = null;
        this.message = '请重发个人令，随后练习撤销。';
        return true;
      }
      return false;
    },
  } };
}
