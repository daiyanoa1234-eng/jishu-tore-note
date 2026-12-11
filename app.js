'use strict';

(() => {
  const data = window.EXERCISE_DATA;
  const byId = new Map(data.exercises.map(exercise => [exercise.id, exercise]));
  const $ = id => document.getElementById(id);
  const exerciseKeys = ['posture', 'action', 'reps', 'point'];
  const commonKeys = ['date', 'therapist', 'clinic', 'frequency', 'caution'];
  const labels = {
    posture: '姿勢', action: '動作', reps: '回数・セット数', point: 'ポイント',
    date: '日付', therapist: '担当者', clinic: '施設', frequency: '頻度', caution: '注意事項'
  };

  // 状態管理。用紙の内容・掲載順・確認はこの画面のメモリだけに保持する。
  const selected = [];
  const common = {...data.defaults};
  let category = 'すべて';
  let query = '';
  const thumbnails = new Map();
  let approved = false;
  let trialOffered = false;
  let trialMode = false;
  let toastTimer;
  let previousMessage;

  function invalidate() {
    approved = false;
    trialOffered = false;
    trialMode = false;
    updateStatus();
  }

  function toggleExercise(id) {
    const index = selected.findIndex(exercise => exercise.id === id);
    if (index >= 0) {
      selected.splice(index, 1);
    } else if (selected.length < 4) {
      selected.push({...byId.get(id)});
    } else {
      toast('4種目を選択中です。選択中の運動を1つ解除してから追加してください。');
      return;
    }
    selectionChanged();
    $('pick-' + id)?.focus({preventScroll: true});
  }

  function selectionChanged() {
    invalidate();
    renderCatalog();
    renderEditors();
    renderPaper();
  }

  function moveExercise(index, step) {
    const next = index + step;
    if (next < 0 || next >= selected.length) return;
    const [exercise] = selected.splice(index, 1);
    selected.splice(next, 0, exercise);
    selectionChanged();
    const group = $('editor-' + exercise.id);
    const preferred = group.querySelector(step < 0 ? '.up' : '.down');
    (preferred.disabled ? group.querySelector('.move:not(:disabled)') : preferred).focus();
    toast(exercise.name + 'を' + (next + 1) + '番目に移動しました。');
  }

  function applyPreset(preset) {
    const members = preset.exerciseIds.map(id =>
      selected.find(exercise => exercise.id === id) ?? {...byId.get(id)});
    selected.splice(0, selected.length, ...members);
    selectionChanged();
    toast('「' + preset.name + '」の' + members.length + '種目を掲載順に選択しました。');
  }

  // 描画。入力文はテキストノードで扱い、入力中は該当する用紙の値だけ更新する。
  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function button(text, onClick, className) {
    const element = node('button', text, className);
    element.type = 'button';
    element.addEventListener('click', onClick);
    return element;
  }

  function toast(message) {
    $('toast').textContent = message;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500);
  }

  function updateStatus() {
    $('approval-status').textContent = approved ? '医療者による確認済み（今回の内容）' : '未確認';
    const status = approved && !trialMode
      ? '医療者による内容・画像・A4版面の確認済み'
      : '医療者確認前・試し印刷用／患者配布不可';
    for (const banner of document.querySelectorAll('.paper-status')) banner.textContent = status;
    document.querySelector('.notice strong').textContent = approved
      ? '医療者による確認済み・今回の内容のみ' : '開発用プレビュー・医療者確認前';
  }

  function renderField(key, record, prefix) {
    const wrapper = node('div', undefined, 'field');
    if (['clinic', 'frequency', 'caution'].includes(key)) wrapper.classList.add('wide');
    const input = node(['action', 'point', 'caution'].includes(key) ? 'textarea' : 'input');
    input.id = prefix + '-' + key;
    input.required = true;
    input.autocomplete = 'off';
    input.value = record[key];
    const label = node('label', labels[key] + '（必須）');
    label.htmlFor = input.id;
    const original = record === common ? data.defaults[key] : byId.get(record.id)[key];
    const reset = button('既定に戻す', () => {
      input.value = original;
      update();
      input.focus();
      toast('「' + labels[key] + '」を既定に戻しました。');
    }, 'reset-field');
    reset.setAttribute('aria-label', (record.name ?? '共通情報') + 'の' + labels[key] + 'を既定に戻す');
    reset.disabled = input.value === original;

    function update() {
      record[key] = input.value;
      reset.disabled = input.value === original;
      invalidate();
      if (record === common) {
        renderCommonValue(key);
      } else {
        $('value-' + record.id + '-' + key).textContent = input.value;
      }
      validate();
    }

    input.addEventListener('input', update);
    const heading = node('div', undefined, 'field-heading');
    heading.append(label, reset);
    wrapper.append(heading, input);
    return wrapper;
  }

  function renderFilters() {
    const options = ['すべて', ...new Set(data.exercises.map(exercise => exercise.category))];
    $('filters').replaceChildren(...options.map(value => {
      const item = button(value, () => {
        category = value;
        for (const control of $('filters').children) {
          control.setAttribute('aria-pressed', String(control === item));
        }
        renderCatalog();
      });
      item.setAttribute('aria-pressed', String(value === category));
      return item;
    }));
  }

  function catalogImage(exercise) {
    if (thumbnails.has(exercise.id)) return thumbnails.get(exercise.id);
    const image = node('img');
    image.alt = exercise.name + 'の候補画像';
    const isSelected = () => selected.some(item => item.id === exercise.id);
    image.addEventListener('load', () => {
      if (isSelected()) validate();
    });
    image.addEventListener('error', () => {
      if (isSelected()) {
        invalidate();
        validate();
      }
    });
    image.src = 'images/' + exercise.thumbnail;
    thumbnails.set(exercise.id, image);
    return image;
  }

  function renderCatalog() {
    const visible = data.exercises.filter(exercise =>
      (category === 'すべて' || category === exercise.category) &&
      exercise.name.normalize('NFKC').toLowerCase().includes(query));
    $('results').textContent = visible.length + '種目';
    $('count').textContent = selected.length + ' / 4 種目';
    $('catalog').replaceChildren(...visible.map(exercise => {
      const picked = selected.some(item => item.id === exercise.id);
      const card = button(undefined, () => toggleExercise(exercise.id), 'exercise-card');
      card.id = 'pick-' + exercise.id;
      card.dataset.id = exercise.id;
      card.setAttribute('aria-pressed', String(picked));
      card.setAttribute('aria-label', exercise.name + '（' + exercise.category + '）');
      const pick = node('span', picked ? '✓' : '＋', 'pick');
      pick.setAttribute('aria-hidden', 'true');
      card.append(pick, catalogImage(exercise), node('span', exercise.category, 'tag'), node('strong', exercise.name));
      return card;
    }));
    if (!visible.length) {
      $('catalog').append(node('p', '該当する種目がありません。種目名を短くするか、部位を「すべて」にしてください。', 'empty-edit'));
    }
  }

  function renderPresets() {
    const presets = data.presets ?? [];
    $('presets').hidden = !presets.length;
    for (const preset of presets) {
      const item = button(preset.name, () => applyPreset(preset), 'preset');
      item.title = preset.exerciseIds.map(id => byId.get(id).name).join('、');
      $('preset-list').append(item);
    }
  }

  function renderEditors() {
    previousMessage = undefined;
    const closed = new Set(Array.from($('editors').querySelectorAll('details:not([open])'), item => item.id));
    $('editors').replaceChildren();
    if (!selected.length) {
      $('editors').append(node('p', '一覧から運動を選ぶと、ここで内容を編集できます。', 'empty-edit'));
    }
    selected.forEach((exercise, index) => {
      const group = node('details', undefined, 'edit-block');
      group.id = 'editor-' + exercise.id;
      group.open = !closed.has(group.id);
      group.append(node('summary', (index + 1) + '　' + exercise.name));
      const actions = node('div', undefined, 'edit-actions');
      for (const [step, label, direction] of [[-1, '↑ 上へ', 'up'], [1, '↓ 下へ', 'down']]) {
        const move = button(label, () => moveExercise(index, step), 'move ' + direction);
        move.disabled = index + step < 0 || index + step >= selected.length;
        move.setAttribute('aria-label', exercise.name + 'を' + (step < 0 ? '上' : '下') + 'へ移動');
        actions.append(move);
      }
      group.append(actions);
      for (const key of exerciseKeys) group.append(renderField(key, exercise, 'exercise-' + exercise.id));
      $('editors').append(group);
    });
  }

  function renderCommonValue(key) {
    $('paper-' + key).textContent = (key === 'therapist' ? '担当：' : '') + common[key];
  }

  function renderPaper() {
    const target = $('paper-exercises');
    $('paper').dataset.count = selected.length;
    target.replaceChildren();
    target.style.setProperty('--rows', Math.max(2, selected.length));
    if (!selected.length) {
      target.append(node('div', '運動を選ぶと、ここに掲載されます。', 'paper-empty'));
    }
    selected.forEach((exercise, index) => {
      const section = node('section', undefined, 'paper-exercise');
      section.dataset.id = exercise.id;
      const title = node('h3');
      title.append(node('span', String(index + 1).padStart(2, '0'), 'exercise-number'), exercise.name);
      const body = node('div', undefined, 'exercise-body');
      const image = node('img');
      image.alt = exercise.name + 'の候補画像';
      image.addEventListener('load', validate);
      image.addEventListener('error', () => {
        if (image.isConnected) {
          invalidate();
          validate();
        }
      });
      image.src = 'images/' + exercise.printImage;
      const details = node('div', undefined, 'exercise-details');
      for (const key of exerciseKeys) {
        const row = node('p', undefined, key === 'reps' ? 'dose' : '');
        const value = node('span', exercise[key]);
        value.id = 'value-' + exercise.id + '-' + key;
        row.dataset.key = key;
        row.append(node('b', key === 'reps' ? '実施量' : labels[key]), value);
        details.append(row);
      }
      body.append(title, details);
      const frame = node('div', undefined, 'exercise-image');
      frame.append(image);
      section.append(frame, body);
      target.append(section);
    });
    validate();
  }

  // 裏面は手書き用。日付の計算にUTCを使い、曜日や月末が端末の時差でずれないようにする。
  function renderCalendar() {
    const month = $('calendar-month').value;
    const days = $('calendar-days');
    days.replaceChildren();
    if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      $('calendar-title').textContent = '記録する月を指定してください';
      return;
    }
    const first = new Date(month + '-01T00:00:00Z');
    const last = new Date(first);
    last.setUTCMonth(first.getUTCMonth() + 1, 0);
    const offset = (first.getUTCDay() + 6) % 7;
    const weeks = Math.ceil((offset + last.getUTCDate()) / 7);
    $('calendar-title').textContent = first.getUTCFullYear() + '年' + (first.getUTCMonth() + 1) + '月';
    for (let week = 0; week < weeks; week++) {
      const row = days.insertRow();
      for (let weekday = 0; weekday < 7; weekday++) {
        const date = week * 7 + weekday - offset + 1;
        const cell = row.insertCell();
        if (date < 1 || date > last.getUTCDate()) continue;
        cell.append(node('strong', String(date), 'calendar-date'));
        for (const label of ['実施', '休み']) {
          cell.append(node('span', label, 'calendar-mark'));
        }
      }
    }
  }

  function showSide(side) {
    $('paper-wrap').dataset.side = side;
    $('view-front').setAttribute('aria-pressed', String(side === 'front'));
    $('view-back').setAttribute('aria-pressed', String(side === 'back'));
  }

  // 検証。縮小の影響を受けないレイアウト寸法で、両面と各運動枠を確認する。
  function problems() {
    const errors = [];
    const add = (message, field) => errors.push({message, field});
    if (selected.length < 2 || selected.length > 4) {
      add('現在' + selected.length + '種目です。運動一覧で2〜4種目を選んでください。');
    }
    const back = $('calendar-paper');
    if (!back.hidden) {
      if (!$('calendar-days').rows.length) {
        add('裏面の対象月が未指定か不正です。「記録する月」に年月を入力してください。', 'calendar-month');
      } else if (back.scrollHeight > back.clientHeight + 1 || back.scrollWidth > back.clientWidth + 1) {
        add('裏面のカレンダーがA4に収まりません。文字サイズを標準に戻して確認してください。');
      }
    }
    for (const key of commonKeys) {
      if (!common[key].trim()) {
        add('共通情報の「' + labels[key] + '」が空欄です。値を入力するか既定に戻してください。', 'common-' + key);
      }
    }
    const sheet = $('paper');
    const crowded = [];
    let overflow = sheet.scrollHeight > sheet.clientHeight + 1 || sheet.scrollWidth > sheet.clientWidth + 1 ||
      $('paper-exercises').clientHeight < 80;

    for (const card of $('paper-exercises').querySelectorAll('.paper-exercise')) {
      const exercise = selected.find(item => item.id === card.dataset.id);
      for (const key of exerciseKeys) {
        if (!exercise[key].trim()) {
          add(exercise.name + 'の「' + labels[key] + '」が空欄です。編集欄で入力するか既定に戻してください。',
            'exercise-' + exercise.id + '-' + key);
        }
      }
      const assets = [
        [card.querySelector('img'), '用紙', exercise.printImage],
        [thumbnails.get(exercise.id), '一覧', exercise.thumbnail]
      ];
      for (const [asset, role, file] of assets) {
        if (!asset?.complete) {
          add(exercise.name + 'の' + role + '画像を読み込み中です。完了までお待ちください。');
        } else if (!asset.naturalWidth) {
          add(exercise.name + 'の' + role + '画像を読み込めません。images/' + file + ' を復元し、再読み込みしてください。');
        }
      }
      const body = card.querySelector('.exercise-body');
      const details = card.querySelector('.exercise-details');
      if (body.clientHeight < 25 || body.scrollHeight > body.clientHeight + 1 ||
          card.scrollHeight > card.clientHeight + 1 || card.scrollWidth > card.clientWidth + 1) {
        overflow = true;
        // 実際の折返し行数で、もっとも掲載面積を使う本文を特定する。
        const rows = Array.from(details.children);
        const tallest = rows.reduce((best, row) =>
          row.querySelector('span').offsetHeight > best.querySelector('span').offsetHeight ? row : best);
        const key = tallest.dataset.key;
        crowded.push({exercise, key});
      }
    }
    if (overflow) {
      // 共通欄が運動枠を押し縮める場合も、長くなった共通欄へ直接案内する。
      const expanded = commonKeys.filter(key => {
        const item = $('paper-' + key);
        return common[key] !== data.defaults[key] && item.scrollHeight > parseFloat(getComputedStyle(item).lineHeight) * 1.5;
      });
      for (const key of expanded) {
        add('共通情報の「' + labels[key] + '」で用紙のスペースが不足しています。文章を短くしてください。', 'common-' + key);
      }
      for (const {exercise, key} of crowded) {
        if (expanded.length && exercise[key] === byId.get(exercise.id)[key]) continue;
        add(exercise.name + 'が掲載枠を超えています。「' + labels[key] +
          '」を短くするか、文字サイズ・種目数を見直してください。', 'exercise-' + exercise.id + '-' + key);
      }
      if (!expanded.length && !crowded.length) {
        add('用紙がA4の範囲を超えています。共通情報を短くするか、用紙設定を見直してください。');
      }
    }
    return errors;
  }

  function validate() {
    const errors = problems();
    const message = errors.length ? errors.map(error => error.message).join('\n') : approved
      ? '今回の用紙を配布用に出力できます。'
      : '試し印刷で版面を確認してください。配布用出力には医療者の確認が必要です。';
    if (message !== previousMessage) {
      for (const input of document.querySelectorAll('[aria-invalid]')) input.removeAttribute('aria-invalid');
      if (errors.length) {
        const list = node('ul');
        for (const {message: description, field} of errors) {
          const entry = node('li');
          if (field) {
            const input = $(field);
            input.setAttribute('aria-invalid', 'true');
            const link = node('a', description);
            link.href = '#' + field;
            link.addEventListener('click', event => {
              event.preventDefault();
              const group = input.closest('details');
              if (group) group.open = true;
              input.focus();
            });
            entry.append(link);
          } else {
            entry.textContent = description;
          }
          list.append(entry);
        }
        $('errors').replaceChildren(list);
      } else {
        $('errors').textContent = message;
      }
      $('errors').classList.toggle('needs-fix', errors.length > 0);
      previousMessage = message;
    }
    $('trial').disabled = errors.length > 0;
    $('review').disabled = errors.length > 0;
    $('print').disabled = errors.length > 0 || !approved;
    document.body.classList.toggle('print-ready', errors.length === 0);
    return errors;
  }

  // 印刷と確認。試し印刷と3項目の明示確認は、現在の内容についてのみ有効。
  function printSheet(trial) {
    if (validate().length || (!trial && !approved)) return;
    trialMode = trial;
    updateStatus();
    try {
      window.print();
    } catch {
      trialMode = false;
      updateStatus();
      toast('印刷画面を開けません。通常のブラウザでこの用紙を開き、試し印刷してください。');
    }
  }

  function openReview() {
    if (validate().length) return;
    if (!trialOffered) {
      toast('先に「確認用の試し印刷」で実際のA4版面を確認してください。');
      return;
    }
    const dialog = $('review-dialog');
    dialog.querySelector('form').reset();
    dialog.showModal();
  }

  $('trial').addEventListener('click', () => printSheet(true));
  $('print').addEventListener('click', () => printSheet(false));
  $('review').addEventListener('click', openReview);
  $('cancel-review').addEventListener('click', () => $('review-dialog').close());
  $('review-dialog').querySelector('form').addEventListener('submit', event => {
    if (!trialOffered || validate().length || !event.currentTarget.checkValidity()) {
      event.preventDefault();
      return;
    }
    approved = true;
    updateStatus();
    validate();
    toast('今回の用紙について、医療者の確認を記録しました。');
  });

  window.addEventListener('beforeprint', () => {
    document.body.classList.add('print-measuring');
    updateStatus();
    const errors = validate();
    if (trialMode && !errors.length) trialOffered = true;
    document.body.classList.remove('print-measuring');
    $('print-block').textContent = '出力できません。画面に戻って修正してください。\n' + errors.map(error => error.message).join('\n');
  });
  window.addEventListener('afterprint', () => {
    trialMode = false;
    updateStatus();
    requestAnimationFrame(validate);
  });

  // 画面だけを縮小し、外枠にも縮小後の幅・高さを予約する。
  function fitPreview() {
    const stage = $('stage');
    const style = getComputedStyle(stage);
    const available = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const paper = $('paper');
    const scale = Math.min(1, available / paper.offsetWidth);
    const wrapper = $('paper-wrap');
    wrapper.style.setProperty('--paper-scale', scale);
    wrapper.style.width = paper.offsetWidth * scale + 'px';
    wrapper.style.height = paper.offsetHeight * scale + 'px';
  }

  for (const key of commonKeys) {
    $('common').append(renderField(key, common, 'common'));
    renderCommonValue(key);
  }
  $('search').addEventListener('input', event => {
    query = event.target.value.normalize('NFKC').trim().toLowerCase();
    renderCatalog();
  });
  const today = new Date();
  const monthInput = $('calendar-month');
  monthInput.value = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0');
  function updateCalendarOption() {
    const include = $('include-calendar').checked;
    monthInput.disabled = !include;
    $('calendar-options').hidden = !include;
    $('calendar-paper').hidden = !include;
    $('duplex-guide').hidden = !include;
    $('sheet-format').textContent = include ? 'A4縦・両面1枚' : 'A4縦・片面1枚';
    showSide(include ? 'back' : 'front');
    if (include) renderCalendar();
    invalidate();
    validate();
  }
  $('include-calendar').addEventListener('change', updateCalendarOption);
  for (const event of ['input', 'change']) {
    monthInput.addEventListener(event, () => {
      renderCalendar();
      showSide('back');
      invalidate();
      validate();
    });
  }
  $('view-front').addEventListener('click', () => showSide('front'));
  $('view-back').addEventListener('click', () => showSide('back'));
  for (const id of ['font-standard', 'font-large']) {
    $(id).addEventListener('change', () => {
      for (const face of document.querySelectorAll('.paper')) {
        face.classList.toggle('large-text', $('font-large').checked);
      }
      invalidate();
      validate();
    });
  }
  renderFilters();
  renderPresets();
  renderCatalog();
  renderEditors();
  renderPaper();
  updateStatus();
  fitPreview();
  new ResizeObserver(fitPreview).observe($('stage'));
})();
