(function () {
  const $ = id => document.getElementById(id);
  const tokenKey = 'wolko-hub-token';
  const requestedVehicle = new URLSearchParams(location.search).get('vehicle');
  /* ── 한/영 (차량 스케줄 페이지와 같은 wolkoCarLang 설정을 공유) ── */
  const I18N = {
    ko: {
      pageTitle: '차량 스케줄', docTitle: '차량 사용 일지 — WOLKO', menuLabel: '차량 메뉴',
      tabReservations: '예약현황', tabMaintenance: '정비 관리', tabLog: '사용 일지', tabDrive: '운행 스케줄',
      h1: '차량 사용 일지', intro: '운행 전 사진 한 장으로 사용 시각과 목적을 남깁니다.', loading: '일지를 불러오는 중…',
      loginTitle: '포탈 로그인', loginHelp: '차량 QR을 새 탭에서 열었다면 다시 로그인해야 할 수 있습니다. 기록자는 로그인 계정으로 자동 저장됩니다.',
      email: '이메일', password: '비밀번호', loginBtn: '로그인하고 계속하기',
      purposeNoteLabel: '어떤 운행인가요? (간단히)', purposeNotePh: '예: 평택 캠프 장보기, 교회 방문', purposeLabel: '운행 목적', purposeNoteNeeded: '사역용 운행 목적을 간단히 적어 주세요.',
      recordTitle: '운행 전 기록', recorder: '기록자', vehicleLabel: '차량 선택', purposeLegend: '사용 목적', ministry: '사역용', personal: '개인용',
      tripKmLabel: '총 운행 거리 (km) *', tripKmNeeded: '총 운행 거리(km)를 입력해 주세요.', photosTitle: '사진 (선택)', photosHelp: '계기판이나 차량 상태가 보이도록 찍어 두면 나중에 확인하기 좋아요. 없어도 저장할 수 있습니다.', photoBeforeTitle: '운행 전 사진', photoAfterTitle: '운행 후 사진', viewPhotoBefore: '운행 전 사진 보기', viewPhotoAfter: '운행 후 사진 보기', tripKmRow: '총 운행',
      photoTitle: '운행 전 사진', photoHelp: '계기판이나 차량 상태가 보이도록 찍어 주세요. 사용 목적을 고르면 카메라를 열 수 있습니다.',
      photoBtn: '카메라 열기 · 사진 선택', photoCamBtn: '카메라로 찍기', photoUploadBtn: '사진 올리기', save: '사용 일지 저장', saving: '저장 중…',
      historyTitle: '최근 사용 내역', historyHelp: '기록은 로그인 계정과 함께 저장됩니다. 사진은 포탈 사용자만 볼 수 있습니다.',
      qrTitle: '차량에 부착할 QR 코드', qrHelp: '고정 차량의 코드를 인쇄해 각 차량에 부착하세요. 스캔하면 해당 차량이 자동 선택됩니다.', qrPrint: 'QR 코드 인쇄',
      photoDialog: '차량 사진', closePhoto: '사진 닫기', photoRemove: '사진 지우기', photoUnreadable: info => `사진 파일을 읽지 못했습니다 (${info}). iCloud에만 있어 이 Mac에 아직 내려받아지지 않은 사진일 수 있어요. 사진 앱에서 사진을 열어 내려받은 뒤, 파일 → 내보내기로 JPG로 저장해서 올려 주세요.`, photoDecodeFail: type => `이 브라우저에서 열 수 없는 사진 형식입니다 (${type}). JPG 또는 PNG 사진으로 올려 주세요. iPhone 사진(HEIC)이면 카메라로 찍기를 쓰거나 JPG로 내보내 주세요.`,
      pickVehicle: '차량을 선택해 주세요', noEntries: '아직 등록된 사용 기록이 없습니다.', viewPhoto: '사진 보기',
      nRecords: n => `${n}건`, latest: '최근', noVehicleRecords: '아직 기록이 없습니다.', manage: '관리', manageDone: '완료', selectAll: '전체 선택', selectedN: n => n ? `${n}건 선택` : '기록을 골라 주세요', editSel: '선택 수정', delSel: '선택 삭제', delSelConfirm: n => `선택한 ${n}건의 기록과 사진을 삭제합니다.\n(삭제 보관함에 백업돼요)\n\n삭제할까요?`, editTitle: '선택한 기록 수정', editHelp: n => `선택한 ${n}건에 적용돼요. 바꾸지 않을 항목은 “변경 안 함”으로 두세요.`, editVehicle: '차량', editUse: '사용 목적', keepAsIs: '변경 안 함', cancelBtn: '취소', editSaveBtn: '저장', editNothing: '바꿀 내용을 골라 주세요.', deleted: n => `${n}건을 삭제했습니다.`, edited: n => `${n}건을 수정했습니다.`, clearConfirm: '지금 있는 모든 사용 기록과 사진을 삭제합니다.\n(삭제 보관함에 백업돼요)\n\n계속하려면 "삭제"라고 입력하세요.', cleared: n => n + '건을 삭제했어요.',
      mileageAfter: '사용 후 마일리지', mileagePh: '사용 후 계기판 km', mileageSave: '저장', mileageEdit: '수정', mileageSaved: '마일리지를 저장했습니다.', mileageFail: '마일리지를 숫자(km)로 입력해 주세요.',
      useMinistry: '사역용', usePersonal: '개인용', timeExif: '사진 촬영 시각', timeSaved: '기록 시각',
      connectFail: '일지 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', loadFail: '일지를 불러오지 못했습니다.',
      photoOpenFail: '사진을 열지 못했습니다.', resizeFail: '사진 크기를 줄이지 못했습니다. 다른 사진을 선택해 주세요.',
      odoBeforeLabel: '운행 전 계기판 (km)', odoAfterLabel: '운행 후 계기판 (km)', odoReading: '계기판 숫자를 읽는 중…', odoFail: '자동으로 읽지 못했습니다. 직접 입력해 주세요.',
      odoAuto: n => `자동 인식: ${n} km — 사진과 다르면 고쳐 주세요.`, odoOrder: '운행 후 값이 운행 전 값보다 작습니다. 숫자를 확인해 주세요.', tripAuto: n => `운행 전·후 계기판으로 총 거리를 계산했습니다: ${n} km (고칠 수 있어요)`,
      loginFail: '로그인하지 못했습니다.', photoDiff: '사진 촬영 시각이 오늘과 다릅니다. 72시간 안에 찍은 사진만 사용할 수 있어요.',
      photoOld: '오래된 사진입니다. 72시간 안에 찍은 사진만 올릴 수 있어요.', photoReadFail: '사진을 읽지 못했습니다.',
      photoTaken: t => `사진 촬영: ${t} (사진 정보 기준)`, photoNoTime: '사진에 촬영 시각 정보가 없어 저장 시각으로 기록됩니다.',
      saved: '사용 일지가 저장됐습니다.', saveFail: '저장하지 못했습니다.',
      draftSaved: d => `작성 중인 내용이 임시 저장됐어요 · ${d}까지 보관돼요`, draftClear: '임시 저장 지우기', draftClearAsk: '임시 저장한 내용과 사진을 지울까요?',
      chargeLegend: '비용 처리 계좌', chargeNeeded: '비용을 처리할 계좌를 골라 주세요.', chargeRow: '처리 계좌', tripDateLabel: '운행 날짜',
      autoKmLine: a => `계기판 ${a.from} → ${a.to} km 사이 빠진 거리로 자동 계산${a.shared > 1 ? ` (빈 기록 ${a.shared}건이 나눠 냄)` : ''}`, autoKmPending: '운행 거리가 비어 있어요 · 다음 기록이 올라오면 앞뒤 계기판 숫자로 자동 계산돼요.', autoKmTag: '자동', splitNoteLabel: '함께 나눠 낼 사람 (선택)', splitNotePh: '예: 김철수, 이영희', splitMinus: '한 명 빼기', splitPlus: '한 명 더하기',
      costTitle: '개인 사용 비용', costTitleMinistry: '사역 사용 비용', costNeedKm: '총 운행 거리를 적거나, 아래에 운행 전 · 후 계기판 사진을 올리면 거리가 채워지고 계산돼요.', costNeedVehicle: '차량을 고르면 계산돼요.', costLoading: '경유 가격과 환율을 불러오는 중…', costFail: '경유 가격을 불러오지 못했어요. 저장하면 서버에서 계산해요.',
      costCalc: c => `기름값 ${c.km} km ÷ ${c.kmPerLiter} km/L × ₩${c.diesel} = ₩${c.fuel}\n정비비 ${c.km} km × ₩${c.maint1} = ₩${c.maint}`,
      costSplit: c => `${c.n}명이 나눠 내면 (본인 포함) 1인당 <strong>₩${c.krw}</strong>${c.usd ? ` · ${c.usd}` : ''}`,
      costBasis: c => `기준: 전국 평균 경유 ₩${c.diesel}/L (${c.dieselDate}${c.fallback ? ' 기본값' : c.near ? ' — 그날 값이 없어 가장 가까운 날 값' : ''})${c.fx ? `\n환율 $1 = ₩${c.fx} (${c.fxDate})` : ''}\n금액은 10원 단위를 버려요.`,
      costLine: c => `${c.ministry ? '사역' : '개인'} 사용 비용 ₩${c.krw}${c.usd ? ` · ${c.usd}` : ''}${c.day ? ` (${c.day} 기준)` : ''}`, costLineSplit: c => `${c.n}명 나눠 1인당 ₩${c.krw}${c.usd ? ` · ${c.usd}` : ''}`, splitWith: '함께',
      tollLabel: '하이패스 사용 금액 (원, 선택)', tollPh: '예: 3400', tollHelp: '하이패스로 낸 통행료를 적으면 운행 비용에 더해져요. 모르면 비워 두고 나중에 기록에서 적어도 돼요.', tollNeeded: '하이패스 금액은 0 이상의 숫자(원)로 적어 주세요.',
      tollCalc: c => `하이패스 ₩${c}`, tollRow: '하이패스', tollEdit: '수정', tollAdd: '하이패스 금액 적기', tollSave: '저장', tollInputPh: '하이패스 금액 (원)', payTitle: '비용 내는 방법', payBank: '농협(NH)', payHolder: '예금주', payCopy: '계좌번호 복사', payCopied: '계좌번호를 복사했어요.', payLine: '비용 내는 계좌: 농협(NH) 301-0278-8185-71 (예금주 (사)한국생명의말씀협회)', editRecord: '기록 수정', editRecordTitle: '이 기록 고치기', editRecordNote: '고치면 누가 언제 무엇을 고쳤는지 아래 수정 기록에 남아요.', editRecordSave: '저장', editRecordCancel: '취소', editRecordSaved: '기록을 고쳤어요.', editLogTitle: '수정 기록', editNone: '없음', fVehicle: '차량', fUse: '사용 목적', fPurpose: '운행 목적', fCharge: '처리 계좌', fSplitNote: '나눠 낼 사람', fSplitCount: '나눌 인원(본인 포함)', fTripKm: '총 운행 거리 (km)', fToll: '하이패스 (원)', fMileage: '사용 후 마일리지', fTripDate: '운행 날짜', fCost: '운행 비용', editNoChange: '바뀐 내용이 없어요.', peopleN: n => `${n}명`,
      stPending: '정산 대기', stPaid: '지불 확인 중', stSettled: '정산 완료',
      stRow: '정산', stPaidBy: c => `${c.name} 님이 보냈다고 표시 · ${c.day}`, stSettledBy: c => `${c.name} 님이 정산 완료 · ${c.day}`,
      stChanged: c => `정산 뒤 금액이 바뀌었어요 (정산한 금액 ₩${c})`,
      stMarkPaid: '보냈어요', stUnmarkPaid: '보냈어요 취소', stSettle: '정산 완료', stUnsettle: '정산 되돌리기',
      stUnsettleAsk: '이 기록의 정산 완료를 되돌릴까요? 되돌린 기록도 남아요.', stFail: '처리하지 못했어요. 잠시 후 다시 해 주세요.',
      stPaidHelp: '계좌로 보냈다면 눌러 주세요. 회계 담당자가 입금을 확인하고 정산을 마칩니다.',
      settleTitle: '개인 사용 정산', settleHelp: () => `개인용 운행 비용입니다. 입금을 확인한 건에 「정산 완료」를 눌러 주세요. 잘못 눌렀으면 정산 완료 목록에서 되돌릴 수 있어요.`,
      settleSum: c => `정산할 건 ${c.count}건 · ₩${c.krw}` + (c.paid ? ` (보냈다고 표시 ${c.paid}건)` : ''),
      settleMonthLabel: '달 고르기', settleMonthAll: '전체 기간', settlePerson: c => `${c.n}건 · ${c.days}`, settlePersonPaid: n => `보냈다고 표시 ${n}건`, settleDetail: '상세보기', settleDetailClose: '접기', settlePersonAsk: c => `${c.name} 님의 ${c.n}건 · ₩${c.krw}을 정산 완료로 처리할까요? 잘못 처리한 건은 정산 완료 목록에서 하나씩 되돌릴 수 있어요.`, settleAll: '모두 고르기', settleBulk: '고른 건 정산 완료', settleBulkN: c => `${c.n}건 정산 완료 · ₩${c.krw}`, settleCount: n => n ? `미처리 ${n}건` : '미처리 없음', mySettleTitle: '내 개인 사용 정산', mySettleHelp: () => '개인용으로 쓴 차량 비용이에요. 아래 계좌로 보낸 뒤 「보냈어요」를 눌러 주세요. 회계 담당자가 입금을 확인하면 「정산 완료」로 바뀌어요.', settleBulkAsk: n => `고른 ${n}건을 정산 완료로 처리할까요? 잘못 처리한 건은 정산 완료 목록에서 하나씩 되돌릴 수 있어요.`,
      settleOpen: '정산할 건', settleDone: '정산 완료', settleNone: '정산할 건이 없어요.', settleDoneNone: '정산 완료된 건이 없어요.', settleLoadFail: '정산 목록을 불러오지 못했어요.',
    },
    en: {
      pageTitle: 'Vehicle Schedule', docTitle: 'Vehicle Usage Log — WOLKO', menuLabel: 'Vehicle menu',
      tabReservations: 'Reservations', tabMaintenance: 'Maintenance', tabLog: 'Usage Log', tabDrive: 'Driving',
      h1: 'Vehicle Usage Log', intro: 'Leave the time and purpose of use with a single pre-drive photo.', loading: 'Loading the log…',
      loginTitle: 'Portal Login', loginHelp: 'If you opened the vehicle QR in a new tab you may need to log in again. The recorder is saved automatically from your account.',
      email: 'Email', password: 'Password', loginBtn: 'Log in and continue',
      purposeNoteLabel: 'What is this trip for? (briefly)', purposeNotePh: 'e.g. Camp grocery run, church visit', purposeLabel: 'Trip purpose', purposeNoteNeeded: 'Please briefly describe the ministry trip.',
      recordTitle: 'Pre-drive record', recorder: 'Recorder', vehicleLabel: 'Vehicle', purposeLegend: 'Purpose of use', ministry: 'Ministry', personal: 'Personal',
      tripKmLabel: 'Total distance driven (km) *', tripKmNeeded: 'Please enter the total distance driven (km).', photosTitle: 'Photos (optional)', photosHelp: 'A photo of the dashboard or the vehicle helps later, but you can save without one.', photoBeforeTitle: 'Before-drive photo', photoAfterTitle: 'After-drive photo', viewPhotoBefore: 'View before photo', viewPhotoAfter: 'View after photo', tripKmRow: 'Trip',
      photoTitle: 'Pre-drive photo', photoHelp: 'Take a photo that shows the dashboard or the vehicle condition. Choose the purpose first to open the camera.',
      photoBtn: 'Open camera · choose photo', photoCamBtn: 'Take photo', photoUploadBtn: 'Upload photo', save: 'Save usage log', saving: 'Saving…',
      historyTitle: 'Recent usage', historyHelp: 'Records are saved with your account. Photos are visible only to portal users.',
      qrTitle: 'QR codes for the vehicles', qrHelp: 'Print the code for each fixed vehicle and attach it. Scanning selects that vehicle automatically.', qrPrint: 'Print QR codes',
      photoDialog: 'Vehicle photo', closePhoto: 'Close photo', photoRemove: 'Remove photo', photoUnreadable: info => `Could not read the photo file (${info}). It may be stored only in iCloud and not downloaded to this Mac yet. Open it in Photos to download it, then File → Export as JPG and upload that.`, photoDecodeFail: type => `This browser cannot open this photo format (${type}). Please use a JPG or PNG. For iPhone photos (HEIC), use Take photo or export as JPG.`,
      pickVehicle: 'Select a vehicle', noEntries: 'No usage records yet.', viewPhoto: 'View photo',
      nRecords: n => `${n} record${n === 1 ? '' : 's'}`, latest: 'Latest', noVehicleRecords: 'No records yet.', manage: 'Manage', manageDone: 'Done', selectAll: 'Select all', selectedN: n => n ? `${n} selected` : 'Select records', editSel: 'Edit selected', delSel: 'Delete selected', delSelConfirm: n => `This deletes the ${n} selected record(s) and their photos.\n(They are kept in a deleted-items backup)\n\nDelete them?`, editTitle: 'Edit selected records', editHelp: n => `Applies to the ${n} selected record(s). Leave anything you do not want to change as “No change”.`, editVehicle: 'Vehicle', editUse: 'Purpose of use', keepAsIs: 'No change', cancelBtn: 'Cancel', editSaveBtn: 'Save', editNothing: 'Choose what to change.', deleted: n => `Deleted ${n} record(s).`, edited: n => `Updated ${n} record(s).`, clearConfirm: 'This deletes ALL current usage records and photos.\n(They are kept in a deleted-items backup)\n\nType DELETE to continue.', cleared: n => n + ' record(s) deleted.',
      mileageAfter: 'Mileage after use', mileagePh: 'Odometer after use (km)', mileageSave: 'Save', mileageEdit: 'Edit', mileageSaved: 'Mileage saved.', mileageFail: 'Enter the mileage as a number (km).',
      useMinistry: 'Ministry', usePersonal: 'Personal', timeExif: 'photo taken', timeSaved: 'recorded',
      connectFail: 'Could not reach the log service. Please try again shortly.', loadFail: 'Could not load the log.',
      photoOpenFail: 'Could not open the photo.', resizeFail: 'Could not shrink the photo. Please choose another one.',
      odoBeforeLabel: 'Odometer before (km)', odoAfterLabel: 'Odometer after (km)', odoReading: 'Reading the odometer…', odoFail: 'Could not read it automatically. Please enter it.',
      odoAuto: n => `Auto-read: ${n} km — please correct it if it differs from the photo.`, odoOrder: 'The after reading is lower than the before reading. Please check the numbers.', tripAuto: n => `Total distance calculated from the odometers: ${n} km (you can edit it)`,
      loginFail: 'Could not log in.', photoDiff: 'The photo was not taken today. Only photos taken within the last 72 hours can be used.',
      photoOld: 'This photo is old. Only photos taken within the last 72 hours can be used.', photoReadFail: 'Could not read the photo.',
      photoTaken: t => `Photo taken: ${t} (from photo data)`, photoNoTime: 'The photo has no capture time, so the save time will be recorded.',
      saved: 'Usage log saved.', saveFail: 'Could not save.',
      draftSaved: d => `Draft saved to your account · kept until ${d}`, draftClear: 'Delete draft', draftClearAsk: 'Delete the saved draft and photos?',
      chargeLegend: 'Charged to', chargeNeeded: 'Please choose the account the cost is charged to.', chargeRow: 'Charged to', tripDateLabel: 'Date of the trip',
      autoKmLine: a => `Worked out from the odometer gap ${a.from} → ${a.to} km${a.shared > 1 ? ` (shared by ${a.shared} blank records)` : ''}`, autoKmPending: 'Distance left blank · it will be worked out from the odometer readings once the next record is in.', autoKmTag: 'auto', splitNoteLabel: 'Splitting the cost with (optional)', splitNotePh: 'e.g. John, Sarah', splitMinus: 'One person fewer', splitPlus: 'One more person',
      costTitle: 'Personal use cost', costTitleMinistry: 'Ministry use cost', costNeedKm: 'Enter the total distance, or add before and after odometer photos below to fill it in and calculate.', costNeedVehicle: 'Select a vehicle to calculate it.', costLoading: 'Loading the diesel price and exchange rate…', costFail: 'Could not load the diesel price. The server will calculate it when you save.',
      costCalc: c => `Fuel ${c.km} km ÷ ${c.kmPerLiter} km/L × ₩${c.diesel} = ₩${c.fuel}\nMaintenance ${c.km} km × ₩${c.maint1} = ₩${c.maint}`,
      costSplit: c => `Split ${c.n} ways (including you): <strong>₩${c.krw}</strong>${c.usd ? ` · ${c.usd}` : ''} each`,
      costBasis: c => `Based on the national average diesel price ₩${c.diesel}/L (${c.dieselDate}${c.fallback ? ', default' : c.near ? ' — nearest day with data' : ''})${c.fx ? `\nExchange rate $1 = ₩${c.fx} (${c.fxDate})` : ''}\nAmounts are rounded down to the nearest ₩100.`,
      costLine: c => `${c.ministry ? 'Ministry' : 'Personal'} use cost ₩${c.krw}${c.usd ? ` · ${c.usd}` : ''}${c.day ? ` (as of ${c.day})` : ''}`, costLineSplit: c => `Split ${c.n} ways: ₩${c.krw}${c.usd ? ` · ${c.usd}` : ''} each`, splitWith: 'With',
      tollLabel: 'Hi-pass toll amount (KRW, optional)', tollPh: 'e.g. 3400', tollHelp: 'Tolls paid with the Hi-pass card are added to the trip cost. Leave it blank if unsure and add it later from the log.', tollNeeded: 'Enter the Hi-pass amount as a number (KRW) of 0 or more.',
      tollCalc: c => `Hi-pass toll ₩${c}`, tollRow: 'Hi-pass', tollEdit: 'Edit', tollAdd: 'Add Hi-pass amount', tollSave: 'Save', tollInputPh: 'Hi-pass amount (KRW)', payTitle: 'How to pay', payBank: 'NongHyup (NH)', payHolder: 'Account holder', payCopy: 'Copy account number', payCopied: 'Account number copied.', payLine: 'Pay to: NongHyup (NH) 301-0278-8185-71 (account holder: (사)한국생명의말씀협회)', editRecord: 'Edit record', editRecordTitle: 'Edit this record', editRecordNote: 'Your changes are logged below with your name and the time.', editRecordSave: 'Save', editRecordCancel: 'Cancel', editRecordSaved: 'Record updated.', editLogTitle: 'Edit history', editNone: 'none', fVehicle: 'Vehicle', fUse: 'Use', fPurpose: 'Trip purpose', fCharge: 'Charged to', fSplitNote: 'Sharing the cost with', fSplitCount: 'People sharing (incl. you)', fTripKm: 'Total distance (km)', fToll: 'Hi-pass (KRW)', fMileage: 'Mileage after use', fTripDate: 'Date of the trip', fCost: 'Trip cost', editNoChange: 'Nothing has changed.', peopleN: n => `${n} people`,
      stPending: 'Unsettled', stPaid: 'Payment sent', stSettled: 'Settled',
      stRow: 'Settlement', stPaidBy: c => `${c.name} marked it as paid · ${c.day}`, stSettledBy: c => `Settled by ${c.name} · ${c.day}`,
      stChanged: c => `The amount changed after settlement (settled at ₩${c})`,
      stMarkPaid: 'I paid', stUnmarkPaid: 'Undo “I paid”', stSettle: 'Mark settled', stUnsettle: 'Undo settlement',
      stUnsettleAsk: 'Undo the settlement of this trip? The undo is logged too.', stFail: 'Could not update. Please try again shortly.',
      stPaidHelp: 'Tap this once you have sent the money. The accountant checks the deposit and settles it.',
      settleTitle: 'Personal use settlement', settleHelp: () => `Personal trip costs. Tap “Mark settled” once the deposit is confirmed. You can undo it from the Settled list.`,
      settleSum: c => `${c.count} to settle · ₩${c.krw}` + (c.paid ? ` (${c.paid} marked as paid)` : ''),
      settleMonthLabel: 'Choose a month', settleMonthAll: 'All months', settlePerson: c => `${c.n} trips · ${c.days}`, settlePersonPaid: n => `${n} marked as paid`, settleDetail: 'Details', settleDetailClose: 'Hide', settlePersonAsk: c => `Mark ${c.name}’s ${c.n} trips (₩${c.krw}) as settled? You can undo any of them one by one from the Settled list.`, settleAll: 'Select all', settleBulk: 'Mark selected settled', settleBulkN: c => `Settle ${c.n} · ₩${c.krw}`, settleCount: n => n ? `${n} to settle` : 'Nothing to settle', mySettleTitle: 'My personal use settlement', mySettleHelp: () => 'Costs of your personal trips. Send the money to the account below, then tap “I paid”. Once the accountant confirms the deposit, it turns to “Settled”.', settleBulkAsk: n => `Mark ${n} selected trips as settled? You can undo any of them one by one from the Settled list.`,
      settleOpen: 'To settle', settleDone: 'Settled', settleNone: 'Nothing to settle.', settleDoneNone: 'Nothing settled yet.', settleLoadFail: 'Could not load the settlement list.',
    },
  };
  let lang = (() => { try { return localStorage.getItem('wolkoCarLang') === 'en' ? 'en' : 'ko'; } catch { return 'ko'; } })();
  const t = (key, arg) => { const v = I18N[lang][key] ?? I18N.ko[key] ?? key; return typeof v === 'function' ? v(arg) : v; };
  const formatTime = value => new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  function applyLang() {
    document.documentElement.lang = lang;
    document.title = t('docTitle');
    document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
    document.querySelectorAll('[data-t-aria]').forEach(el => el.setAttribute('aria-label', t(el.dataset.tAria)));
    document.querySelectorAll('[data-t-ph]').forEach(el => { el.placeholder = t(el.dataset.tPh); });
    $('langKoBtn').classList.toggle('is-active', lang === 'ko');
    $('langEnBtn').classList.toggle('is-active', lang === 'en');
    const select = $('vehicleSelect');
    if (select.options.length) select.options[0].text = t('pickVehicle');
    if (!$('logApp').hidden) { renderChargeOptions(); renderEntries(); renderCost(); renderSettle(); }
  }
  function setLang(next) {
    if (next === lang) return;
    lang = next;
    try { localStorage.setItem('wolkoCarLang', lang); } catch {}
    applyLang();
  }
  let entries = [];
  let me = null;
  let photoBlob = null;
  // 사진은 이 시간(72시간) 안에 찍은 것만 쓴다.
  const PHOTO_MAX_AGE_MS = 72 * 60 * 60_000;
  const PHOTO_AGE_CHECK = true;
  let photoTakenAt = null;
  let previewUrl = null;
  let photoAfterBlob = null;
  let previewAfterUrl = null;
  let fullPhotoUrl = null;

  // 예전 기록에 이메일이 이름 자리에 저장돼 있어도 이름처럼 보이게 한다
  /* ── 임시 저장: 작성 중인 내용·사진을 로그인 계정에 30일 보관 (서버 /api/car/usage-draft) ── */
  let draftTimer = null, draftReady = false, draftChecked = false;
  const draftDate = iso => new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ko-KR', { dateStyle: 'medium' }).format(new Date(iso));
  function showDraftNote(draft) {
    $('draftNote').hidden = !draft;
    if (draft) $('draftText').textContent = t('draftSaved', draftDate(draft.expiresAt));
  }
  function draftFields() {
    return { vehicleId: $('vehicleSelect').value, useType: document.querySelector('input[name="useType"]:checked')?.value || '', purpose: $('purposeNote').value, chargeAccount: chargeValue(), splitNote: $('splitNote').value, tripDate: $('tripDate').value, tripKm: $('tripKm').value, tollKrw: $('tollKrw').value };
  }
  async function saveDraftNow() {
    const f = draftFields();
    const empty = !f.useType && !f.purpose.trim() && !f.splitNote.trim() && !f.tripKm.trim() && !f.tollKrw.trim() && !photoBlob && !photoAfterBlob;
    try {
      if (empty) { await fetch('/api/car/usage-draft', { method: 'DELETE', headers: headers() }); showDraftNote(null); return; }
      const response = await fetch('/api/car/usage-draft', { method: 'PUT', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(f) });
      if (response.ok) showDraftNote((await response.json()).draft);
    } catch { /* 임시 저장은 부가 기능이라 실패해도 작성은 계속된다 */ }
  }
  function scheduleDraftSave() {
    if (!draftReady) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftNow, 800);
  }
  async function uploadDraftPhoto(which, blob) {
    if (!draftReady) return;
    try {
      const extra = which === 'before' && photoTakenAt ? { 'X-Photo-Taken-At': photoTakenAt } : {};
      const response = await fetch(`/api/car/usage-draft?photo=${which}`, { method: 'PUT', headers: { ...headers(), ...extra }, body: blob });
      if (response.ok) { showDraftNote((await response.json()).draft); scheduleDraftSave(); }
    } catch { /* 위와 같음 */ }
  }
  function showSlotPhoto(slot, blob, timeText) {
    slot.blob = blob;
    if (slot.url) URL.revokeObjectURL(slot.url);
    slot.url = URL.createObjectURL(blob);
    $(slot.preview).src = slot.url;
    $(slot.preview).hidden = false;
    $(slot.time).textContent = timeText;
  }
  function resetForm() {
    $('vehicleSelect').value = requestedVehicle && [...$('vehicleSelect').options].some(o => o.value === requestedVehicle) ? requestedVehicle : '';
    document.querySelectorAll('input[name="useType"]').forEach(r => { r.checked = false; });
    $('purposeNote').value = '';
    setCharge('');
    $('splitNote').value = ''; splitManual = null; $('tripDate').value = '';
    $('tripKm').value = ''; $('tollKrw').value = '';
    ['odoBefore', 'odoAfter'].forEach(id => { $(id).value = ''; }); ['odoBeforeHint', 'odoAfterHint', 'tripAutoHint'].forEach(id => { $(id).textContent = ''; });
    photoTakenAt = null;
    Object.values(photoSlots).forEach(slot => {
      slot.blob = null;
      if (slot.url) URL.revokeObjectURL(slot.url);
      slot.url = null;
      $(slot.input).value = '';
      $(slot.preview).hidden = true;
      $(slot.time).textContent = '';
    });
    updateReady();
  }
  async function restoreDraft() {
    if (draftChecked) { draftReady = true; return; }
    draftChecked = true;
    try {
      const response = await fetch('/api/car/usage-draft', { headers: headers() });
      const draft = response.ok ? (await response.json()).draft : null;
      if (!draft) return;
      const select = $('vehicleSelect');
      // 차량 QR로 들어왔다면 QR의 차량이 우선
      if (!(requestedVehicle && select.value === requestedVehicle) && [...select.options].some(o => o.value === draft.vehicleId)) select.value = draft.vehicleId;
      const radio = document.querySelector(`input[name="useType"][value="${draft.useType}"]`);
      if (radio) { radio.checked = true; updateReady(); }
      $('purposeNote').value = draft.purpose || '';
      setCharge(draft.chargeAccount || '');
      $('splitNote').value = draft.splitNote || '';
      if (draft.tripDate) $('tripDate').value = draft.tripDate;
      $('tripKm').value = draft.tripKm || '';
      $('tollKrw').value = draft.tollKrw || '';
      if (draft.hasPhoto) {
        const photo = await fetch('/api/car/usage-draft?photo=before', { headers: headers() });
        if (photo.ok) {
          photoTakenAt = draft.photoTakenAt || null;
          showSlotPhoto(photoSlots.before, await photo.blob(), photoTakenAt ? t('photoTaken', formatTime(photoTakenAt)) : t('photoNoTime'));
        }
      }
      if (draft.hasPhotoAfter) {
        const photo = await fetch('/api/car/usage-draft?photo=after', { headers: headers() });
        if (photo.ok) showSlotPhoto(photoSlots.after, await photo.blob(), '');
      }
      updateReady();
      showDraftNote(draft);
    } catch { /* 불러오지 못해도 새로 작성할 수 있다 */ }
    finally { draftReady = true; }
  }
  const shownName = name => String(name || '').includes('@') ? String(name).split('@')[0] : String(name || '');
  function headers() { return { Authorization: `Bearer ${sessionStorage.getItem(tokenKey) || ''}` }; }
  function showLogin(message = '') {
    $('loadStatus').hidden = true;
    $('logApp').hidden = true;
    $('loginPanel').hidden = false;
    $('loginError').textContent = message;
  }
  function updateReady() {
    const purpose = document.querySelector('input[name="useType"]:checked');
    const ministry = purpose && purpose.value === 'ministry';
    $('purposeNoteWrap').hidden = !ministry;
    $('purposeNote').required = !!ministry;
    $('purposeNote').placeholder = t('purposeNotePh');
    if (!ministry) $('purposeNote').value = '';
    $('chargeWrap').hidden = !ministry;
    if (!ministry) setCharge('');
    const personal = purpose && purpose.value === 'personal';
    $('splitNoteWrap').hidden = !personal;
    // 운행 날짜 · 비용은 사역용 · 개인용 모두, 나눠 내기는 개인용만
    $('tripDateWrap').hidden = !purpose;
    $('splitNote').placeholder = t('splitNotePh');
    $('tripDate').max = kstDay(Date.now() + 86400000);
    if (!personal) { $('splitNote').value = ''; splitManual = null; }
    if (!purpose) $('tripDate').value = '';
    else { if (!$('tripDate').value) $('tripDate').value = kstDay(); loadCostRates(tripDay()); }
    renderCost();
    const tripKm = Number($('tripKm').value);
    // 총 운행 거리는 사역용 · 개인용 모두 꼭 적는다(운행 전 · 후 계기판 사진을 올리면 자동으로 채워진다)
    const tripOk = $('tripKm').value.trim() !== '' && Number.isFinite(tripKm) && tripKm >= 0 && tripKm <= 5000 && tollValue() !== null;
    // 사진은 선택이고, 차량 · 사용 목적 · 총 운행 거리(km)는 꼭 있어야 저장할 수 있다.
    $('saveButton').disabled = !purpose || !$('vehicleSelect').value || !tripOk || (ministry && (!$('purposeNote').value.trim() || !chargeValue()));
  }

  /* ── 운행 비용(사역용 · 개인용): 기름값(거리 ÷ 연비 × 전국 평균 경유 가격) + 정비비(km당 35원), 달러 환산, 나눠 내기(개인용) ──
     서버(functions/lib/carCost.js)와 같은 식으로 미리 보여 주고, 저장할 때는 서버가 다시 계산해 기록에 남긴다. */
  // 운행 날짜마다 그날의 경유 가격 · 환율을 서버에서 받아 둔다 (값: 기준값 객체 · 'loading' · 'fail')
  const ratesByDay = new Map();
  let splitManual = null;
  const kstDay = (ms = Date.now()) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
  const tripDay = () => /^\d{4}-\d{2}-\d{2}$/.test($('tripDate').value) ? $('tripDate').value : kstDay();
  async function loadCostRates(day) {
    if (ratesByDay.has(day)) return;
    ratesByDay.set(day, 'loading');
    try {
      const response = await fetch(`/api/car/cost-rates?date=${day}`, { headers: headers() });
      const data = await response.json();
      if (!response.ok || !(data.dieselKrw > 0)) throw new Error();
      ratesByDay.set(day, data);
    } catch { ratesByDay.set(day, 'fail'); setTimeout(() => ratesByDay.delete(day), 30000); }
    renderCost();
  }
  // 메모에서 함께 낼 사람 수를 짐작한다(본인 제외): "3명" · "총 4명" 같은 숫자, 아니면 쉼표 · 슬래시 · and 등으로 나눈 이름 수.
  // 띄어 쓴 한글 이름(예: "김철수 이영희")은 한 사람씩 센다. "나" · "본인" · "me" 는 빼고 센다.
  function guessOthers(text) {
    const s = String(text || '').trim();
    if (!s) return 0;
    const num = s.match(/(\d+)\s*(?:명|분|people|persons?|ppl|pax)/i);
    if (num) { const n = Number(num[1]); return /(총|모두|전체|다 ?해서|\btotal\b|\ball\b)/i.test(s) ? Math.max(1, n - 1) : n; }
    const self = /^(나|저|본인|me|myself|i)$/i;
    return s.split(/[,，、\/&+;·\n]|\s+(?:and|및)\s+/i).map(x => x.trim()).filter(x => x && !self.test(x))
      .reduce((n, part) => { const words = part.split(/\s+/); return n + (words.length > 1 && words.every(w => /^[가-힣]{2,4}$/.test(w)) ? words.length : 1); }, 0);
  }
  // 나눌 인원(본인 포함). −/+ 로 고친 값이 있으면 그 값.
  const splitPeople = () => splitManual ?? Math.min(30, guessOthers($('splitNote').value) + 1);
  const won = n => Math.round(n).toLocaleString('ko-KR');
  // 하이패스 사용 금액(원): 비우면 0, 잘못된 값이면 null — 서버(carCost.js cleanToll)와 같은 규칙
  const tollValue = () => { const raw = $('tollKrw').value.trim().replace(/[,\s₩원]/g, ''); if (raw === '') return 0; const n = Number(raw); return Number.isInteger(n) && n >= 0 && n <= 1000000 ? n : null; };
  const usdText = (krw, rate) => rate > 0 ? '$' + (krw / rate).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
  const shortDay = iso => iso ? new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ko-KR', { month: 'short', day: 'numeric' }).format(new Date(iso + 'T12:00:00+09:00')) : '';
  function renderCost() {
    const use = document.querySelector('input[name="useType"]:checked')?.value || '';
    const personal = use === 'personal';
    $('costBox').hidden = !use;
    $('payBox').hidden = !personal;   // 내는 방법은 개인용일 때만(사역용은 처리 계좌로 정산)
    if (!use) return;
    $('costTitle').textContent = personal ? t('costTitle') : t('costTitleMinistry');
    const set = (total, usd, calc) => { $('costTotal').textContent = total; $('costTotalUsd').textContent = usd; $('costCalc').textContent = calc; };
    $('costSplit').hidden = true; $('costBasis').textContent = '';
    const costRates = ratesByDay.get(tripDay());
    if (!costRates || typeof costRates !== 'object') { set('—', '', costRates === 'fail' ? t('costFail') : t('costLoading')); return; }
    const vehicleId = $('vehicleSelect').value;
    const km = Number($('tripKm').value);
    if (!vehicleId) { set('—', '', t('costNeedVehicle')); return; }
    if ($('tripKm').value.trim() === '' || !Number.isFinite(km) || km < 0) { set('—', '', t('costNeedKm')); return; }
    const kmPerLiter = costRates.kmPerLiter?.[vehicleId] ?? costRates.defaultKmPerLiter ?? 11;
    const fuel = Math.round(km / kmPerLiter * costRates.dieselKrw);
    const maint = Math.round(km * costRates.maintenancePerKm);
    // 합계 · 1인당은 10원 단위를 버린다(100원 단위) — 서버(carCost.js)와 같은 식
    const floor100 = v => Math.floor(v / 100) * 100;
    const exact = fuel + maint;
    const toll = tollValue() || 0;   // 하이패스는 실제 낸 금액이라 100원 단위로 버리지 않고 그대로 더한다
    const total = floor100(exact) + toll;
    const kmText = km.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 1 });
    set('₩' + won(total), usdText(total, costRates.usdKrw), t('costCalc', { km: kmText, kmPerLiter, diesel: won(costRates.dieselKrw), fuel: won(fuel), maint1: won(costRates.maintenancePerKm), maint: won(maint) }) + (toll ? '\n' + t('tollCalc', won(toll)) : ''));
    if (personal && $('splitNote').value.trim()) {
      const n = splitPeople();
      const each = floor100(exact / n) + Math.floor(toll / n);
      $('costSplitText').innerHTML = t('costSplit', { n, krw: won(each), usd: usdText(each, costRates.usdKrw) });
      $('costSplit').hidden = false;
      $('splitMinus').disabled = n <= 2; $('splitPlus').disabled = n >= 30;
    }
    $('costBasis').textContent = t('costBasis', { diesel: won(costRates.dieselKrw), dieselDate: shortDay(costRates.dieselDate), fallback: costRates.dieselSource === 'default', near: costRates.dieselSource === 'nearest', fx: costRates.usdKrw > 0 ? costRates.usdKrw.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '', fxDate: shortDay(costRates.fxDate) });
  }
  // 기록 펼침: 저장 당시 계산한 비용과 나눠 낼 사람
  function costLine(entry) {
    const c = entry.cost;
    const box = document.createElement('span');
    box.className = 'log-line-cost';
    if (!c) { box.classList.add('is-pending'); box.textContent = t('autoKmPending'); return box; }
    box.textContent = t('costLine', { ministry: entry.useType === 'ministry', krw: won(c.totalKrw), usd: usdText(c.totalKrw, c.usdKrw), day: shortDay(entry.tripDate) });
    if (c.splitCount > 1) box.textContent += ' · ' + t('costLineSplit', { n: c.splitCount, krw: won(c.perPersonKrw), usd: usdText(c.perPersonKrw, c.usdKrw) });
    if (entry.autoKm && !entry.autoKm.pending) {
      const n = v => Number(v).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 1 });
      const how = document.createElement('span'); how.textContent = t('autoKmLine', { from: n(entry.autoKm.from), to: n(entry.autoKm.to), shared: entry.autoKm.shared }); box.append(how);
    }
    if (entry.splitNote) { const who = document.createElement('span'); who.textContent = `${t('splitWith')}: ${entry.splitNote}`; box.append(who); }
    if (entry.useType === 'personal') { const pay = document.createElement('span'); pay.className = 'log-line-pay'; pay.textContent = t('payLine'); box.append(pay); }
    return box;
  }

  /* ── 사역용 비용 처리 계좌 (목록은 서버 functions/lib/carUsage.js 의 CHARGE_ACCOUNTS) ── */
  let chargeAccounts = [];
  const chargeName = id => { const a = chargeAccounts.find(x => x.id === id); return a ? (lang === 'en' ? a.en : a.ko) : id; };
  const chargeValue = () => document.querySelector('input[name="chargeAccount"]:checked')?.value || '';
  const setCharge = id => document.querySelectorAll('input[name="chargeAccount"]').forEach(r => { r.checked = r.value === id; });
  function renderChargeOptions() {
    const keep = chargeValue();
    $('chargeOptions').replaceChildren(...chargeAccounts.map(a => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio'; input.name = 'chargeAccount'; input.value = a.id; input.checked = a.id === keep;
      const span = document.createElement('span'); span.textContent = chargeName(a.id);
      label.append(input, span);
      return label;
    }));
  }

  // 목록만 다시 받아 그린다 (빈 기록의 자동 계산은 서버가 목록을 줄 때 한다)
  async function refreshEntries() {
    try {
      const response = await fetch('/api/car/usage', { headers: headers() });
      const data = await response.json();
      if (response.ok && Array.isArray(data.entries)) { entries = data.entries; entries.forEach(e => { if (e.settle) e.settle = overlaySettle(e.id, e.settle); }); renderEntries(); }
    } catch { /* 지금 목록을 그대로 둔다 */ }
    loadSettle();   // 금액 · 개인용 여부가 바뀌었을 수 있다
  }

  async function loadData() {
    const response = await fetch('/api/car/usage', { headers: headers() });
    if (response.status === 401) { showLogin(); return; }
    const data = await response.json().catch(() => ({ error: t('connectFail') }));
    if (!response.ok || !data.user || !Array.isArray(data.vehicles)) {
      throw new Error(data.error || t('loadFail'));
    }
    $('loadStatus').hidden = true;
    $('loginPanel').hidden = true;
    $('logApp').hidden = false;
    me = data.user;
    $('manageBtn').hidden = me.role !== 'master';   // 관리(선택 수정·삭제)는 마스터 계정만
    $('currentUser').textContent = shownName(data.user.name);
    const select = $('vehicleSelect');
    select.replaceChildren(new Option(t('pickVehicle'), ''));
    data.vehicles.forEach(vehicle => select.add(new Option(vehicle.name, vehicle.id)));
    if (data.vehicles.some(vehicle => vehicle.id === requestedVehicle)) select.value = requestedVehicle;
    chargeAccounts = Array.isArray(data.chargeAccounts) ? data.chargeAccounts : [];
    renderChargeOptions();
    entries = data.entries || [];
    renderEntries();
    renderSettle();
    loadSettle();
    updateReady();
    await restoreDraft();
  }

  const openVehicles = new Set(), openEntries = new Set();
  let manageMode = false;
  const selected = new Set();
  function syncManage() {
    const master = me && me.role === 'master';
    if (!master) { manageMode = false; selected.clear(); }
    $('manageBtn').textContent = manageMode ? t('manageDone') : t('manage');
    $('manageBtn').classList.toggle('on', manageMode);
    $('manageBar').hidden = !manageMode;
    const n = selected.size;
    $('selectedCount').textContent = t('selectedN', n);
    $('editSelBtn').disabled = !n; $('delSelBtn').disabled = !n;
    $('selectAll').checked = entries.length > 0 && n === entries.length;
    $('selectAll').indeterminate = n > 0 && n < entries.length;
  }

  /* ── 개인 사용 정산 (서버 /api/car/settle · functions/lib/carSettle.js) ──
     정산 대기 → (본인 '보냈어요') 지불 확인 중 → (회계 담당자 '정산 완료') 정산 완료. 회계 담당자는 정산 완료를 되돌릴 수 있다. */
  const ST_KEY = { pending: 'stPending', paid: 'stPaid', settled: 'stSettled' };
  function settleBadge(status) {
    const b = document.createElement('span');
    b.className = 'log-line-settle is-' + (ST_KEY[status] ? status : 'pending');
    b.textContent = t(ST_KEY[status] || 'stPending');
    return b;
  }
  const dayOf = iso => iso ? shortDay(kstDay(Date.parse(iso))) : '';
  /* 방금 누른 결과는 1분 30초 동안 화면에 그대로 둔다 — 서버 목록이 조금 늦게 따라올 수 있어서(되돌아 보이지 않게) */
  const recentSettle = new Map();
  const remember = (id, settle) => recentSettle.set(id, { settle, until: Date.now() + 90000 });
  function overlaySettle(id, settle) {
    const r = recentSettle.get(id);
    if (!r) return settle;
    if (Date.now() > r.until || (settle && settle.status === r.settle.status)) { recentSettle.delete(id); return settle; }
    return r.settle;
  }
  async function settleAction(id, action) {
    const response = await fetch('/api/car/settle', { method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ id, action }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || t('stFail'));
    remember(id, data.item.settle);
    const entry = entries.find(e => e.id === id);
    if (entry) entry.settle = data.item.settle;
    renderEntries();
    loadSettle();
    return data.item;
  }
  function settleButtons(id, s, own) {
    const out = [];
    const add = (label, action, ask, cls) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'log-settle-btn' + (cls ? ' ' + cls : ''); b.textContent = t(label);
      b.addEventListener('click', async () => {
        if (ask && !confirm(t(ask))) return;
        b.disabled = true;
        try { await settleAction(id, action); } catch (error) { alert(error.message); b.disabled = false; }
      });
      out.push(b);
    };
    if (own && s.status === 'pending') add('stMarkPaid', 'paid', '', '');
    if (own && s.status === 'paid') add('stUnmarkPaid', 'unpaid', '', '');
    if (me && me.canSettle && s.status !== 'settled') add('stSettle', 'settle', '', 'is-go');
    if (me && me.canSettle && s.status === 'settled') add('stUnsettle', 'unsettle', 'stUnsettleAsk', '');
    return out;
  }
  function settleBlock(entry) {
    const s = entry.settle;
    const box = document.createElement('div');
    box.className = 'log-settle';
    const head = document.createElement('span');
    head.className = 'log-settle-head';
    const label = document.createElement('b'); label.textContent = t('stRow');
    const amt = document.createElement('span'); amt.textContent = '₩' + won(s.amountKrw);
    head.append(label, settleBadge(s.status), amt);
    box.append(head);
    const notes = [];
    if (s.paidAt) notes.push(t('stPaidBy', { name: shownName(s.paidName), day: dayOf(s.paidAt) }));
    if (s.status === 'settled') notes.push(t('stSettledBy', { name: shownName(s.settledName), day: dayOf(s.settledAt) }));
    if (s.amountChanged) notes.push(t('stChanged', won(s.settledKrw)));
    const own = me && entry.userEmail === me.email;
    if (own && s.status === 'pending') notes.push(t('stPaidHelp'));
    notes.forEach(n => { const p = document.createElement('span'); p.className = 'log-settle-note'; p.textContent = n; box.append(p); });
    const btns = settleButtons(entry.id, s, own);
    if (btns.length) { const row = document.createElement('span'); row.className = 'log-settle-actions'; row.append(...btns); box.append(row); }
    return box;
  }
  /* 정산 칸: 회계 담당자는 모든 사람의 정산할 건 · 정산 완료 목록, 운전자는 내 개인용 기록(서버가 본인 것만 준다) */
  const SETTLE = { data: null, tab: 'open', state: 'idle', selected: new Set(), busy: false, rows: [], gen: 0, month: '', people: new Set(), opened: location.hash === '#settle' };   // opened: 회계 칸을 펼쳤는지, month: 정산할 건에서 고른 달, people: 상세보기를 연 사람
  // 위에 붙어 있는 머리글(폰: 차량 머리글, PC: 포탈 머리글) 높이 — 정산 칸 제목과 '고른 건' 줄이 그 밑에 가려지지 않게
  function stickyTop() {
    let bottom = 0;
    document.querySelectorAll('header, .car-header, [class*="header"]').forEach(el => {
      const cs = getComputedStyle(el);
      if (cs.position !== 'sticky' && cs.position !== 'fixed') return;
      const r = el.getBoundingClientRect();
      if (r.height && r.top <= 1 && r.bottom > bottom && r.bottom < innerHeight / 2) bottom = r.bottom;
    });
    return Math.round(bottom);
  }
  async function loadSettle() {
    // 개인용 기록이 없는 운전자는 정산 목록을 받지 않는다(서버가 운행 기록 전체를 읽어야 해서)
    if (!me || !(me.canSettle || me.settleMine || entries.some(e => e.useType === 'personal' && e.userEmail === me.email))) {
      SETTLE.gen++;
      if (SETTLE.data) { SETTLE.data = null; renderSettle(); }   // 개인용을 사역용으로 고친 뒤 예전 목록이 남지 않게
      return;
    }
    const gen = ++SETTLE.gen;   // 늦게 도착한 예전 응답이 새 목록을 덮지 않게
    SETTLE.state = 'loading';
    try {
      const response = await fetch('/api/car/settle', { headers: headers() });
      const data = await response.json().catch(() => ({}));
      if (gen !== SETTLE.gen) return;
      if (!response.ok) throw new Error(data.error || t('settleLoadFail'));
      data.items.forEach(it => { it.settle = overlaySettle(it.id, it.settle); });
      // 요약도 (방금 누른 결과까지 반영한) 목록에서 다시 센다
      const open = data.items.filter(it => it.settle.status !== 'settled');
      data.summary = { count: open.length, totalKrw: open.reduce((sum, it) => sum + it.settle.amountKrw, 0), paid: open.filter(it => it.settle.status === 'paid').length };
      SETTLE.data = data; SETTLE.state = 'ok';
    } catch { if (gen !== SETTLE.gen) return; SETTLE.state = 'fail'; }
    renderSettle();
    // 포탈 알림에서 /portal/car-log/#settle 로 들어오면 (펼친 채로) 한 번 내려간다
    if (location.hash === '#settle' && !SETTLE.scrolled) { SETTLE.scrolled = true; scrollToSettle(); }   // 처음 한 번만 — 칸이 안 보이면 그냥 넘어간다
  }
  // 정산 칸 제목이 위에 붙은 머리글 바로 밑에 오게
  function scrollToSettle() {
    if (!$('settle').hidden) scrollTo({ top: Math.max(0, $('settle').getBoundingClientRect().top + scrollY - stickyTop() - 12) });
  }
  $('settleToggle').addEventListener('click', () => { SETTLE.opened = !SETTLE.opened; renderSettle(); });
  // 이미 이 화면에 있을 때 #settle 로 옮겨 와도 펼친다
  addEventListener('hashchange', () => { if (location.hash === '#settle') { SETTLE.opened = true; renderSettle(); scrollToSettle(); } });
  function renderSettle() {
    const panel = $("settle");
    if (!panel) return;
    const d = SETTLE.data, acct = !!(me && me.canSettle);
    // 운전자에게는 아직 정산 안 된 내 기록이 있을 때만 보인다(모두 정산되면 사용 내역의 배지로 충분)
    panel.hidden = !me || (!acct && !(d && d.items.some(it => it.settle.status !== 'settled')));
    if (panel.hidden) { SETTLE.tab = 'open'; return; }
    panel.style.setProperty('--settle-stick', stickyTop() + 'px');
    $('settleTitle').textContent = t(acct ? 'settleTitle' : 'mySettleTitle');
    // 회계 칸은 접어 두고 미처리 건수만 보인다. 펼치면 같은 숫자가 요약 줄에 있어 머리글에서는 뺀다
    const shut = acct && !SETTLE.opened;
    panel.classList.toggle('is-shut', shut);
    $('settleBody').hidden = shut;
    $('settleToggle').hidden = !acct;
    $('settleToggle').setAttribute('aria-expanded', String(!shut));
    $('settleCount').textContent = !shut ? '' : d ? t('settleCount', d.summary.count) : (SETTLE.state === 'fail' ? t('settleLoadFail') : '');
    $('settleCount').classList.toggle('has-open', !!(d && d.summary.count));
    $('settleHelp').textContent = t(acct ? 'settleHelp' : 'mySettleHelp');
    $('settlePay').hidden = acct;
    $('settleSum').textContent = d ? t('settleSum', { count: d.summary.count, krw: won(d.summary.totalKrw), paid: d.summary.paid }) : (SETTLE.state === 'fail' ? t('settleLoadFail') : '');
    document.querySelectorAll('[data-settle-tab]').forEach(b => { const on = b.dataset.settleTab === SETTLE.tab; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
    const list = $('settleList');
    const focusKey = list.contains(document.activeElement) ? document.activeElement.dataset.fk : '';   // 다시 그려도 키보드 위치를 잃지 않게
    list.replaceChildren();
    $('settleMonth').hidden = true;
    const bulk = $('settleBulk');
    bulk.hidden = true;
    if (!d) return;
    const open = SETTLE.tab === 'open', pick = open && acct;   // 여러 건 고르기는 회계 담당자만
    const monthLabel = m => new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ko-KR', { year: 'numeric', month: 'long' }).format(new Date(m + '-15T12:00:00+09:00'));
    if (pick) {
      // 달 고르기: 그 달 것만 보인다 — 이미 낸 지난달 기록을 '모두 고르기'로 한 번에 닫을 수 있게
      const months = new Set(d.items.filter(it => it.settle.status !== 'settled').map(it => it.tripDate.slice(0, 7)));
      if (!months.has(SETTLE.month)) SETTLE.month = '';
      const sel = $('settleMonth');
      sel.replaceChildren(new Option(t('settleMonthAll'), ''), ...[...months].sort().reverse().map(m => new Option(monthLabel(m), m)));
      sel.value = SETTLE.month;
      sel.hidden = months.size < 2;
    }
    const rows = d.items.filter(it => open === (it.settle.status !== 'settled') && (!pick || !SETTLE.month || it.tripDate.startsWith(SETTLE.month)))
      .sort((a, b) => open ? a.tripDate.localeCompare(b.tripDate) : String(b.settle.settledAt).localeCompare(String(a.settle.settledAt)));
    // 고른 건 중 목록에 없어진 것(정산 완료 등)은 뺀다
    const openIds = new Set(rows.map(it => it.id));
    if (pick) [...SETTLE.selected].forEach(id => { if (!openIds.has(id)) SETTLE.selected.delete(id); });   // 다른 탭을 볼 때는 고른 것을 그대로 둔다
    if (!rows.length) { const p = document.createElement('p'); p.className = 'log-empty'; p.textContent = t(open ? 'settleNone' : 'settleDoneNone'); list.append(p); return; }
    const fmtKm = v => v == null ? '' : `${Number(v).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 1 })} km`;
    const check = (checked, label, onChange, mixed = false) => {
      const c = document.createElement('input');
      c.type = 'checkbox'; c.className = 'log-settle-check'; c.checked = checked; c.indeterminate = mixed; c.setAttribute('aria-label', label);
      c.addEventListener('change', () => onChange(c.checked));
      return c;
    };
    const pickAll = (items, on) => { items.forEach(x => (on ? SETTLE.selected.add(x.id) : SETTLE.selected.delete(x.id))); renderSettle(); };
    const metaLine = text => { const n = document.createElement('span'); n.className = 'log-settle-meta'; n.textContent = text; return n; };
    const sumOf = items => items.reduce((sum, x) => sum + x.settle.amountKrw, 0);
    const makeRow = (cls, box, title, metas, krw, side) => {
      const row = document.createElement('div');
      row.className = 'log-settle-row' + (box ? ' has-check' : '') + (box && box.checked ? ' is-selected' : '') + cls;
      const main = document.createElement('span'); main.className = 'log-settle-main';
      const who = document.createElement('b'); who.textContent = title;
      main.append(who, ...metas.filter(Boolean).map(metaLine));
      const amt = document.createElement('b'); amt.className = 'log-settle-amt'; amt.textContent = '₩' + won(krw);
      const end = document.createElement('span'); end.className = 'log-settle-side'; end.append(...side);
      row.append(...(box ? [box] : []), main, amt, end);
      list.append(row);
    };
    // 운행 한 건. sub: 사람 줄 아래 펼친 항목 — 이름은 위에 있으니 날짜를 굵게(운전자 화면도 모두 내 기록이라 같다)
    const itemRow = (it, sub) => {
      const named = acct && !sub, day = shortDay(it.tripDate);
      const box = pick ? check(SETTLE.selected.has(it.id), `${shownName(it.userName)} ${it.tripDate}`, on => pickAll([it], on)) : null;
      if (box) box.dataset.fk = 'c:' + it.id;
      makeRow(sub ? ' is-sub' : '', box, named ? shownName(it.userName) : day, [
        [named ? day : '', it.vehicleName, fmtKm(it.km), it.splitNote ? `${t('splitWith')}: ${it.splitNote}` : ''].filter(Boolean).join(' · '),
        it.settle.status === 'settled' ? t('stSettledBy', { name: shownName(it.settle.settledName), day: dayOf(it.settle.settledAt) })
          : it.settle.paidAt && acct ? t('stPaidBy', { name: shownName(it.settle.paidName), day: dayOf(it.settle.paidAt) }) : '',
      ], it.settle.amountKrw, [settleBadge(it.settle.status), ...settleButtons(it.id, it.settle, !acct)]);
    };
    if (!pick) rows.forEach(it => itemRow(it, false));
    else {
      // 정산할 건(회계): 같은 사람 것은 한 금액으로 합치고 상세보기에서 한 건씩. 보냈다고 표시한 사람이 먼저
      const people = new Map();
      rows.forEach(it => { const k = it.userEmail || it.userName; if (!people.has(k)) people.set(k, []); people.get(k).push(it); });
      const paidOf = items => items.filter(x => x.settle.status === 'paid').length;
      [...people].sort(([, a], [, b]) => (paidOf(b) > 0) - (paidOf(a) > 0) || shownName(a[0].userName).localeCompare(shownName(b[0].userName))).forEach(([key, items]) => {
        if (items.length === 1) { itemRow(items[0], false); return; }
        const name = shownName(items[0].userName), krw = sumOf(items), paid = paidOf(items), shown = SETTLE.people.has(key);
        const picked = items.filter(x => SETTLE.selected.has(x.id)).length;
        const box = check(picked === items.length, name, on => pickAll(items, on), picked > 0 && picked < items.length);
        box.dataset.fk = 'p:' + key;
        const first = shortDay(items[0].tripDate), last = shortDay(items[items.length - 1].tripDate);
        const more = document.createElement('button');
        more.type = 'button'; more.className = 'log-settle-btn'; more.dataset.fk = 'd:' + key;
        more.textContent = t(shown ? 'settleDetailClose' : 'settleDetail'); more.setAttribute('aria-expanded', String(shown));
        more.setAttribute('aria-label', `${name} ${more.textContent}`);
        more.addEventListener('click', () => { if (shown) SETTLE.people.delete(key); else SETTLE.people.add(key); renderSettle(); });
        const done = document.createElement('button');
        done.type = 'button'; done.className = 'log-settle-btn is-go'; done.textContent = t('stSettle'); done.disabled = SETTLE.busy;
        done.setAttribute('aria-label', `${name} ${t('stSettle')}`);
        done.addEventListener('click', () => settleMany(items.map(x => x.id), t('settlePersonAsk', { name, n: items.length, krw: won(krw) })));
        makeRow(shown ? ' is-person is-open' : ' is-person', box, name, [t('settlePerson', { n: items.length, days: first === last ? first : `${first} ~ ${last}` }), paid ? t('settlePersonPaid', paid) : ''], krw, [more, done]);
        if (shown) items.forEach(it => itemRow(it, true));
      });
    }
    if (pick) {
      bulk.hidden = false;
      const n = SETTLE.selected.size;
      const all = $('settleAll');
      all.checked = n > 0 && n === rows.length; all.indeterminate = n > 0 && n < rows.length;
      const krw = rows.filter(x => SETTLE.selected.has(x.id)).reduce((sum, x) => sum + x.settle.amountKrw, 0);
      // 고른 건수 · 금액은 버튼에 — 목록을 내리는 동안에도 머리글 밑에 붙어 있다
      $('settleBulkBtn').textContent = n ? t('settleBulkN', { n, krw: won(krw) }) : t('settleBulk');
      $('settleBulkBtn').disabled = !n || SETTLE.busy;
      SETTLE.rows = rows;
    }
    if (focusKey) [...list.querySelectorAll('[data-fk]')].find(el => el.dataset.fk === focusKey)?.focus({ preventScroll: true });
  }
  $('settleMonth').addEventListener('change', e => { SETTLE.month = e.target.value; renderSettle(); });   // 안 보이게 된 건은 renderSettle 이 고른 것에서 뺀다
  $('settleAll').addEventListener('change', e => { (SETTLE.rows || []).forEach(x => (e.target.checked ? SETTLE.selected.add(x.id) : SETTLE.selected.delete(x.id))); renderSettle(); });
  $('settleBulkBtn').addEventListener('click', () => { const ids = [...SETTLE.selected]; settleMany(ids, t('settleBulkAsk', ids.length)); });
  // 여러 건 정산 완료 — 고른 건 · 한 사람의 건 모두 여기로
  async function settleMany(ids, ask) {
    if (!ids.length || SETTLE.busy || !confirm(ask)) return;
    SETTLE.busy = true; renderSettle();
    try {
      for (let i = 0; i < ids.length; i += 50) {   // 서버는 한 번에 50건까지
        const response = await fetch('/api/car/settle', { method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(i, i + 50), action: 'settle' }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || t('stFail'));
        data.items.forEach(item => { remember(item.id, item.settle); const e = entries.find(x => x.id === item.id); if (e) e.settle = item.settle; SETTLE.selected.delete(item.id); });
      }
    } catch (error) { alert(error.message); }
    SETTLE.busy = false;
    renderEntries();
    await loadSettle();
  }
  document.querySelectorAll('[data-settle-tab]').forEach(b => b.addEventListener('click', () => { SETTLE.tab = b.dataset.settleTab; renderSettle(); }));
  addEventListener('resize', () => { const p = $('settle'); if (p && !p.hidden) p.style.setProperty('--settle-stick', stickyTop() + 'px'); });

  function renderEntries() {
    const list = $('entryList');
    [...selected].forEach(id => { if (!entries.some(e => e.id === id)) selected.delete(id); });
    syncManage();
    list.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'log-empty';
      empty.textContent = t('noEntries');
      list.append(empty);
      return;
    }
    // 차량마다 카드 하나 — 카드를 누르면 그 차량의 기록이 한 줄씩 펼쳐지고, 한 줄을 누르면 사진 · 마일리지가 열린다
    const vehicles = [...$('vehicleSelect').options].filter(o => o.value).map(o => ({ id: o.value, name: o.text }));
    entries.forEach(e => { if (!vehicles.some(v => v.id === e.vehicleId)) vehicles.push({ id: e.vehicleId, name: e.vehicleName }); });
    const fmtKm = v => `${Number(v).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 1 })} km`;
    // 한 줄에는 이번에 달린 거리(총 운행 km)를 먼저 보여주고, 예전 기록은 사용 후 마일리지를 보여준다.
    const kmText = e => e.tripKm != null ? fmtKm(e.tripKm) : e.autoKm && e.autoKm.km != null ? `${fmtKm(e.autoKm.km)} · ${t('autoKmTag')}` : e.mileageAfter != null ? fmtKm(e.mileageAfter) : '';
    const shortTime = value => new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
    vehicles.forEach(vehicle => {
      const mine = entries.filter(e => e.vehicleId === vehicle.id);
      const open = openVehicles.has(vehicle.id);
      const card = document.createElement('section');
      card.className = 'log-vehicle' + (open ? ' is-open' : '');
      const head = document.createElement('button');
      head.type = 'button'; head.className = 'log-vehicle-head'; head.setAttribute('aria-expanded', String(open));
      const latest = mine[0];
      head.innerHTML = '<span class="log-vehicle-name"></span><span class="log-vehicle-sub"></span><svg class="log-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6l6 -6"/></svg>';
      head.querySelector('.log-vehicle-name').textContent = vehicle.name;
      head.querySelector('.log-vehicle-sub').textContent = latest ? `${t('nRecords', mine.length)} · ${t('latest')} ${shortTime(latest.photoTakenAt)} · ${shownName(latest.userName)}` : t('noVehicleRecords');
      head.addEventListener('click', () => { if (openVehicles.has(vehicle.id)) openVehicles.delete(vehicle.id); else openVehicles.add(vehicle.id); renderEntries(); });
      card.append(head);
      if (open) {
        const body = document.createElement('div');
        body.className = 'log-vehicle-body';
        if (!mine.length) { const p = document.createElement('p'); p.className = 'log-empty'; p.textContent = t('noVehicleRecords'); body.append(p); }
        mine.forEach(entry => {
          const row = document.createElement('article');
          const expanded = openEntries.has(entry.id);
          row.className = 'log-line' + (expanded ? ' is-open' : '') + (manageMode ? ' has-check' : '') + (manageMode && selected.has(entry.id) ? ' is-selected' : '');
          const line = document.createElement('div');
          line.className = 'log-line-head';
          if (manageMode) {
            const check = document.createElement('input');
            check.type = 'checkbox'; check.className = 'log-entry-check'; check.checked = selected.has(entry.id);
            check.setAttribute('aria-label', `${entry.vehicleName} ${formatTime(entry.photoTakenAt)}`);
            check.addEventListener('change', () => { if (check.checked) selected.add(entry.id); else selected.delete(entry.id); row.classList.toggle('is-selected', check.checked); syncManage(); });
            line.append(check);
          }
          const toggle = document.createElement('button');
          toggle.type = 'button'; toggle.className = 'log-line-toggle'; toggle.setAttribute('aria-expanded', String(expanded));
          toggle.innerHTML = '<span class="log-line-time"></span><span class="log-line-who"></span><span class="log-line-tags"><span class="log-line-use"></span></span><span class="log-line-km"></span><svg class="log-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6l6 -6"/></svg>';
          toggle.querySelector('.log-line-time').textContent = shortTime(entry.photoTakenAt);
          const who = toggle.querySelector('.log-line-who');
          const whoName = document.createElement('span');
          whoName.className = 'log-line-name'; whoName.textContent = shownName(entry.userName);
          who.append(whoName);
          const noteText = [entry.purpose, entry.chargeAccount && chargeName(entry.chargeAccount)].filter(Boolean).join(' · ');
          if (noteText) {
            const note = document.createElement('span');
            note.className = 'log-line-note'; note.textContent = noteText; note.title = noteText;
            who.append(note);
          }
          const use = toggle.querySelector('.log-line-use');
          use.textContent = entry.useType === 'ministry' ? t('useMinistry') : t('usePersonal');
          use.classList.add(entry.useType === 'ministry' ? 'is-ministry' : 'is-personal');
          // 개인용 정산 상태(본인 · 회계 담당자에게만 서버가 보내 준다)
          if (entry.useType === 'personal' && entry.settle) toggle.querySelector('.log-line-tags').prepend(settleBadge(entry.settle.status));
          const kmLabel = kmText(entry);
          toggle.querySelector('.log-line-km').textContent = kmLabel;
          if (kmLabel) toggle.classList.add('has-km');
          toggle.addEventListener('click', () => { if (openEntries.has(entry.id)) openEntries.delete(entry.id); else openEntries.add(entry.id); renderEntries(); });
          line.append(toggle);
          row.append(line);
          if (expanded) {
            const detail = document.createElement('div');
            detail.className = 'log-line-body';
            const info = document.createElement('span');
            info.className = 'log-line-info';
            info.textContent = `${formatTime(entry.photoTakenAt)} · ${entry.timeSource === 'exif' ? t('timeExif') : t('timeSaved')}`;
            const photoButtons = [];
            if (entry.hasPhoto !== false) {
              const before = document.createElement('button');
              before.type = 'button'; before.className = 'log-photo-btn'; before.textContent = entry.hasPhotoAfter ? t('viewPhotoBefore') : t('viewPhoto');
              before.addEventListener('click', () => openPhoto(entry.id));
              photoButtons.push(before);
            }
            if (entry.hasPhotoAfter) {
              const after = document.createElement('button');
              after.type = 'button'; after.className = 'log-photo-btn'; after.textContent = t('viewPhotoAfter');
              after.addEventListener('click', () => openPhoto(entry.id, 'after'));
              photoButtons.push(after);
            }
            if (entry.purpose) {
              const purpose = document.createElement('span');
              purpose.className = 'log-line-purpose';
              purpose.textContent = `${t('purposeLabel')}: ${entry.purpose}`;
              detail.append(purpose);
            }
            if (entry.chargeAccount) {
              const charge = document.createElement('span');
              charge.className = 'log-line-purpose';
              charge.textContent = `${t('chargeRow')}: ${chargeName(entry.chargeAccount)}`;
              detail.append(charge);
            }
            if (entry.cost || (entry.autoKm && entry.autoKm.pending)) detail.append(costLine(entry));
            if (entry.useType === 'personal' && entry.settle) detail.append(settleBlock(entry));
            if (entry.tripDate && entry.tripDate !== kstDay(Date.parse(entry.photoTakenAt))) {
              const td = document.createElement('span');
              td.className = 'log-line-purpose';
              td.textContent = `${t('fTripDate')}: ${entry.tripDate}`;
              detail.append(td);
            }
            detail.append(info, ...photoButtons, tollBlock(entry), mileageBlock(entry));
            if (me && (entry.userEmail === me.email || me.role === 'master')) detail.append(editRecordBlock(entry));
            if (Array.isArray(entry.editLog) && entry.editLog.length) detail.append(editLogBlock(entry));
            row.append(detail);
          }
          body.append(row);
        });
        card.append(body);
      }
      list.append(card);
    });
  }

  /* 개인용 비용 계좌번호 복사 */
  const PAY_ACCOUNT = '301-0278-8185-71';
  [['payCopy', 'payAccountNo'], ['settlePayCopy', 'settlePayNo']].forEach(([btn, no]) => $(btn).addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(PAY_ACCOUNT); $(btn).textContent = t('payCopied'); }
    catch (e) { const r = document.createRange(); r.selectNodeContents($(no)); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    setTimeout(() => { $(btn).textContent = t('payCopy'); }, 2000);
  }));

  /* ── 지난 기록 고치기(본인 · 마스터) — 고치면 서버가 누가 · 언제 · 무엇을 바꿨는지 수정 기록(editLog)에 남긴다 ── */
  let editingRecord = null;   // 지금 수정 칸이 열린 기록 id — 목록을 다시 그려도 열린 채로
  let editDraft = {};         // 그 칸에 쓰던 값(목록을 다시 그려도 남게) — 다른 기록을 열면 비운다
  const vehicleLabel = id => { const o = [...$('vehicleSelect').options].find(x => x.value === id); return o ? o.text : id; };
  function fieldValue(field, v) {
    if (v === null || v === undefined || v === '') return t('editNone');
    if (field === 'vehicleId') return vehicleLabel(v);
    if (field === 'useType') return v === 'ministry' ? t('useMinistry') : t('usePersonal');
    if (field === 'chargeAccount') return chargeName(v);
    if (field === 'tripKm' || field === 'mileageAfter') return `${Number(v).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { maximumFractionDigits: 1 })} km`;
    if (field === 'tollKrw' || field === 'cost') return `₩${won(v)}`;
    if (field === 'splitCount') return t('peopleN', v);
    return String(v);
  }
  const FIELD_LABEL = { tripDate: 'fTripDate', vehicleId: 'fVehicle', useType: 'fUse', purpose: 'fPurpose', chargeAccount: 'fCharge', splitNote: 'fSplitNote', splitCount: 'fSplitCount', tripKm: 'fTripKm', tollKrw: 'fToll', mileageAfter: 'fMileage', cost: 'fCost' };
  function editLogBlock(entry) {
    const box = document.createElement('div');
    box.className = 'log-editlog';
    const title = document.createElement('p');
    title.className = 'log-editlog-title'; title.textContent = t('editLogTitle');
    const list = document.createElement('ol');
    entry.editLog.slice().reverse().forEach(item => {   // 최근 수정이 위
      const li = document.createElement('li');
      const head = document.createElement('span');
      head.className = 'log-editlog-who';
      head.textContent = `${formatTime(item.at)} · ${shownName(item.name || item.by)}`;
      li.append(head);
      (item.changes || []).forEach(c => {   // 바뀐 항목마다 한 줄: "총 운행 거리  30 km → 35 km"
        const what = document.createElement('span');
        what.className = 'log-editlog-what';
        const name = document.createElement('b');
        name.textContent = t(FIELD_LABEL[c.field] || c.field).replace(/\s*\(.*\)$/, '');
        const from = document.createElement('span'), to = document.createElement('span');
        from.className = to.className = 'log-editlog-val' + (c.field === 'purpose' || c.field === 'splitNote' ? ' is-text' : '');
        from.textContent = fieldValue(c.field, c.from); to.textContent = fieldValue(c.field, c.to);
        what.append(name, ' ', from, ' → ', to);
        li.append(what);
      });
      list.append(li);
    });
    box.append(title, list);
    return box;
  }
  function editRecordBlock(entry) {
    const box = document.createElement('div');
    box.className = 'log-edit';
    if (editingRecord !== entry.id) {
      const open = document.createElement('button');
      open.type = 'button'; open.className = 'log-photo-btn'; open.textContent = t('editRecord');
      open.addEventListener('click', () => { editingRecord = entry.id; editDraft = {}; renderEntries(); });
      box.append(open);
      return box;
    }
    const field = (labelKey, control) => { const l = document.createElement('label'); l.className = 'log-edit-field'; const s2 = document.createElement('span'); s2.textContent = t(labelKey); l.append(s2, control); return l; };
    const input = (type, value, attrs = {}) => { const i = document.createElement('input'); i.type = type; i.value = value ?? ''; Object.assign(i, attrs); return i; };
    const select = (options, value) => { const sl = document.createElement('select'); options.forEach(([v, text]) => sl.add(new Option(text, v))); sl.value = value ?? ''; return sl; };
    const title = document.createElement('p');
    title.className = 'log-edit-title'; title.textContent = t('editRecordTitle');
    // 처음 값(이 기록 그대로) — 저장할 때 이것과 다른 칸만 보낸다
    const orig = { tripDate: entry.tripDate || kstDay(Date.parse(entry.photoTakenAt || entry.recordedAt) || Date.now()), vehicleId: entry.vehicleId, useType: entry.useType,
      purpose: entry.purpose || '', chargeAccount: entry.chargeAccount || '', splitNote: entry.splitNote || '', splitCount: String(entry.splitCount || 1),
      tripKm: entry.tripKm == null ? '' : String(entry.tripKm), tollKrw: entry.tollKrw ? String(entry.tollKrw) : '' };
    const val = k => (k in editDraft ? editDraft[k] : orig[k]);
    const date = input('date', val('tripDate'), { max: kstDay(Date.now() + 86400000), min: '2020-01-01' });
    const vehicles = [...$('vehicleSelect').options].filter(o => o.value).map(o => [o.value, o.text]);
    if (!vehicles.some(v => v[0] === entry.vehicleId)) vehicles.push([entry.vehicleId, entry.vehicleName || entry.vehicleId]);
    const vehicle = select(vehicles, val('vehicleId'));
    const use = select([['ministry', t('useMinistry')], ['personal', t('usePersonal')]], val('useType'));
    const purpose = input('text', val('purpose'), { maxLength: 60 });
    const charge = select([['', '—'], ...chargeAccounts.map(a => [a.id, chargeName(a.id)])], val('chargeAccount'));
    const splitNote = input('text', val('splitNote'), { maxLength: 120 });
    const splitCount = input('number', val('splitCount'), { min: 1, max: 30, step: 1, inputMode: 'numeric' });
    const tripKm = input('number', val('tripKm'), { min: 0, max: 5000, step: 0.1, inputMode: 'decimal' });
    const toll = input('number', val('tollKrw'), { min: 0, step: 1, inputMode: 'numeric' });
    const controls = { tripDate: date, vehicleId: vehicle, useType: use, purpose, chargeAccount: charge, splitNote, splitCount, tripKm, tollKrw: toll };
    Object.entries(controls).forEach(([k, el]) => { const keep = () => { editDraft[k] = el.value; }; el.addEventListener('input', keep); el.addEventListener('change', keep); });
    const ministryFields = [field('fPurpose', purpose), field('fCharge', charge)];
    const personalFields = [field('fSplitNote', splitNote), field('fSplitCount', splitCount)];
    const syncUse = () => { const m = use.value === 'ministry'; ministryFields.forEach(f => { f.hidden = !m; }); personalFields.forEach(f => { f.hidden = m; }); };
    use.addEventListener('change', syncUse);
    splitNote.addEventListener('input', () => { splitCount.value = String(Math.min(30, guessOthers(splitNote.value) + 1)); editDraft.splitCount = splitCount.value; });
    const grid = document.createElement('div');
    grid.className = 'log-edit-grid';
    grid.append(field('fTripDate', date), field('fVehicle', vehicle), field('fUse', use), ...ministryFields, ...personalFields, field('fTripKm', tripKm), field('fToll', toll));
    syncUse();
    const note = document.createElement('p');
    note.className = 'log-edit-note'; note.textContent = t('editRecordNote');
    const err = document.createElement('p');
    err.className = 'log-edit-error'; err.setAttribute('role', 'alert');
    const actions = document.createElement('div');
    actions.className = 'log-edit-buttons';
    const save = document.createElement('button');
    save.type = 'button'; save.className = 'log-edit-save'; save.textContent = t('editRecordSave');
    const cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'log-edit-cancel'; cancel.textContent = t('editRecordCancel');
    cancel.addEventListener('click', () => { editingRecord = null; editDraft = {}; renderEntries(); });
    save.addEventListener('click', async () => {
      // 바뀐 칸만 보낸다 — 손대지 않은 칸(운행 거리가 없던 예전 기록 등)은 그대로. 사역용 ↔ 개인용을 바꾸면 그쪽 칸을 함께 보낸다
      const ministry = use.value === 'ministry', useChanged = use.value !== orig.useType;
      const edit = {};
      Object.entries(controls).forEach(([k, el]) => {
        if (k === 'useType') return;
        const forUse = ['purpose', 'chargeAccount'].includes(k) ? ministry : ['splitNote', 'splitCount'].includes(k) ? !ministry : true;
        if (!forUse) return;
        if (el.value.trim() !== String(orig[k]).trim() || (useChanged && ['purpose', 'chargeAccount', 'splitNote', 'splitCount'].includes(k))) edit[k] = el.value;
      });
      if (useChanged) edit.useType = use.value;
      if (!Object.keys(edit).length) { err.textContent = t('editNoChange'); return; }
      err.textContent = '';
      save.disabled = true;
      try {
        const response = await fetch('/api/car/usage', { method: 'PATCH', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ id: entry.id, edit }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || t('saveFail'));
        Object.keys(entry).forEach(k => { delete entry[k]; });   // 지워진 항목(계좌 · 메모 등)이 남지 않게 통째로 바꾼다
        Object.assign(entry, data.entry);
        editingRecord = null; editDraft = {};
        openVehicles.add(entry.vehicleId); openEntries.add(entry.id);   // 다른 차량으로 옮겼어도 그 기록이 펼쳐진 채로 보이게
        $('photoTime').textContent = t('editRecordSaved');
        refreshEntries();   // 바뀐 비용 · 빠진 거리 계산을 서버에서 다시 받아 그린다
      } catch (error) { err.textContent = error.message; save.disabled = false; }
    });
    actions.append(save, cancel);
    box.classList.add('is-editing');
    box.append(title, grid, note, err, actions);
    return box;
  }

  // 하이패스 사용 금액: 값이 있으면 보여주고, 본인 기록(또는 마스터)이면 나중에 적거나 고칠 수 있다 — 고치면 운행 비용이 다시 계산된다
  function tollBlock(entry) {
    const box = document.createElement('div');
    box.className = 'log-mileage log-toll';
    const mine = me && (entry.userEmail === me.email || me.role === 'master');
    const draw = editing => {
      box.replaceChildren();
      if (!editing) {
        if (entry.tollKrw) {
          const text = document.createElement('span');
          text.className = 'log-mileage-value';
          text.textContent = `${t('tollRow')} ₩${won(entry.tollKrw)}`;
          box.append(text);
        }
        if (mine) {
          const edit = document.createElement('button');
          edit.type = 'button'; edit.className = 'log-link'; edit.textContent = entry.tollKrw ? t('tollEdit') : t('tollAdd');
          edit.addEventListener('click', () => draw(true));
          box.append(edit);
        }
        return;
      }
      const input = document.createElement('input');
      input.type = 'number'; input.inputMode = 'numeric'; input.min = '0'; input.step = '1';
      input.placeholder = t('tollInputPh'); input.setAttribute('aria-label', t('tollRow'));
      if (entry.tollKrw) input.value = entry.tollKrw;
      const save = document.createElement('button');
      save.type = 'button'; save.textContent = t('tollSave');
      save.addEventListener('click', async () => {
        const raw = input.value.trim(), n = raw === '' ? 0 : Number(raw);
        if (!Number.isInteger(n) || n < 0 || n > 1000000) { $('formError').textContent = t('tollNeeded'); return; }
        $('formError').textContent = '';
        save.disabled = true;
        try {
          const response = await fetch('/api/car/usage', { method: 'PATCH', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ id: entry.id, tollKrw: n }) });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || t('saveFail'));
          if (!data.entry.tollKrw) delete entry.tollKrw;
          Object.assign(entry, data.entry);
          refreshEntries();   // 바뀐 비용을 목록에 다시 그린다
        } catch (error) { $('formError').textContent = error.message; save.disabled = false; }
      });
      box.append(input, save);
      input.focus();
    };
    draw(false);
    return box;
  }

  // 사용 후 마일리지: 값이 있으면 보여주고, 본인 기록이면 입력/수정할 수 있다
  function mileageBlock(entry) {
    const box = document.createElement('div');
    box.className = 'log-mileage';
    const mine = me && (entry.userEmail === me.email || me.role === 'master');
    const draw = editing => {
      box.replaceChildren();
      if (entry.mileageAfter != null && !editing) {
        const text = document.createElement('span');
        text.className = 'log-mileage-value';
        text.textContent = `${t('mileageAfter')} ${Number(entry.mileageAfter).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR')} km`;
        box.append(text);
        if (mine) {
          const edit = document.createElement('button');
          edit.type = 'button'; edit.className = 'log-link'; edit.textContent = t('mileageEdit');
          edit.addEventListener('click', () => draw(true));
          box.append(edit);
        }
        return;
      }
      if (!mine) return;
      const input = document.createElement('input');
      input.type = 'number'; input.inputMode = 'numeric'; input.min = '0'; input.step = '1';
      input.placeholder = t('mileagePh'); input.setAttribute('aria-label', t('mileageAfter'));
      if (entry.mileageAfter != null) input.value = entry.mileageAfter;
      const save = document.createElement('button');
      save.type = 'button'; save.textContent = t('mileageSave');
      save.addEventListener('click', async () => {
        const km = Number(input.value);
        if (input.value === '' || !Number.isInteger(km) || km < 0) { $('formError').textContent = t('mileageFail'); return; }
        $('formError').textContent = '';
        save.disabled = true;
        try {
          const response = await fetch('/api/car/usage', { method: 'PATCH', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ id: entry.id, mileageAfter: km }) });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || t('saveFail'));
          Object.assign(entry, data.entry);
          draw(false);
          refreshEntries();
        } catch (error) { $('formError').textContent = error.message; save.disabled = false; }
      });
      box.append(input, save);
    };
    draw(false);
    return box;
  }

  async function openPhoto(id, which = '') {
    const response = await fetch(`/api/car/usage-photo?id=${encodeURIComponent(id)}${which ? '&which=' + which : ''}`, { headers: headers() });
    if (!response.ok) { $('formError').textContent = t('photoOpenFail'); return; }
    if (fullPhotoUrl) URL.revokeObjectURL(fullPhotoUrl);
    fullPhotoUrl = URL.createObjectURL(await response.blob());
    $('fullPhoto').src = fullPhotoUrl;
    $('photoDialog').hidden = false;
  }

  function closePhoto() {
    $('photoDialog').hidden = true;
    $('fullPhoto').removeAttribute('src');
    if (fullPhotoUrl) URL.revokeObjectURL(fullPhotoUrl);
    fullPhotoUrl = null;
  }

  function readExifDate(file) {
    return readAllBytes(file, 512 * 1024).then(buffer => {
      const view = new DataView(buffer);
      if (view.byteLength < 12 || view.getUint16(0) !== 0xffd8) return null;
      let offset = 2;
      while (offset + 4 < view.byteLength) {
        if (view.getUint8(offset) !== 0xff) break;
        const marker = view.getUint8(offset + 1);
        if (marker === 0xda || marker === 0xd9) break;
        const length = view.getUint16(offset + 2);
        if (length < 2 || offset + 2 + length > view.byteLength) break;
        if (marker === 0xe1 && view.getUint32(offset + 4) === 0x45786966) {
          const base = offset + 10;
          if (base + 8 > view.byteLength) return null;
          const little = view.getUint16(base) === 0x4949;
          const get16 = at => view.getUint16(at, little);
          const get32 = at => view.getUint32(at, little);
          const ascii = (at, count) => {
            if (at < 0 || at + count > view.byteLength) return '';
            return String.fromCharCode(...new Uint8Array(buffer, at, count)).replace(/\0.*$/, '');
          };
          const tag = (ifd, wanted) => {
            if (ifd < 0 || ifd + 2 > view.byteLength) return null;
            const count = get16(ifd);
            for (let i = 0; i < count && i < 256; i++) {
              const at = ifd + 2 + i * 12;
              if (at + 12 > view.byteLength) break;
              if (get16(at) === wanted) return { type: get16(at + 2), count: get32(at + 4), value: get32(at + 8), at };
            }
            return null;
          };
          const exif = tag(base + get32(base + 4), 0x8769);
          if (!exif) return null;
          const ifd = base + exif.value;
          const dateTag = tag(ifd, 0x9003);
          if (!dateTag || dateTag.type !== 2 || dateTag.count < 19 || dateTag.count > 40) return null;
          const raw = ascii(base + dateTag.value, dateTag.count);
          const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(raw);
          if (!match) return null;
          const zoneTag = tag(ifd, 0x9011);
          const zone = zoneTag?.type === 2 && zoneTag.count <= 7
            ? ascii(zoneTag.count <= 4 ? zoneTag.at + 8 : base + zoneTag.value, zoneTag.count) : '';
          const [, year, month, day, hour, minute, second] = match.map(Number);
          const date = /^[-+]\d{2}:\d{2}$/.test(zone)
            ? new Date(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}${zone}`)
            : new Date(year, month - 1, day, hour, minute, second);
          return Number.isFinite(date.getTime()) ? date : null;
        }
        offset += 2 + length;
      }
      return null;
    }).catch(() => null);
  }

  // 파일 내용을 읽는 방법을 차례로 시도한다(브라우저마다 되는 방법이 다르다). 모두 실패하면 방법별 오류 이름을 담아 던진다.
  async function readAllBytes(file, limit) {
    const part = limit ? file.slice(0, limit) : file;
    const errors = [];
    const attempts = [
      ['blob', () => part.arrayBuffer()],
      ['reader', () => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsArrayBuffer(part); })],
      ['response', () => new Response(part).arrayBuffer()],
      ['fetch', async () => { const u = URL.createObjectURL(part); try { return await (await fetch(u)).arrayBuffer(); } finally { URL.revokeObjectURL(u); } }],
    ];
    for (const [name, run] of attempts) {
      try { if (typeof part.arrayBuffer !== 'function' && name === 'blob') throw new Error('unsupported'); const buffer = await run(); if (buffer && buffer.byteLength > 0) return buffer; errors.push(`${name}:empty`); }
      catch (error) { errors.push(`${name}:${error?.name || 'error'}`); }
    }
    throw Object.assign(new Error('unreadable'), { detail: errors.join(',') });
  }

  // 열리지 않는 사진의 진단용 설명 — 이름 속 형식이 아니라 파일 앞부분(시그니처)으로 실제 형식을 알려 준다
  async function describeFile(file) {
    let actual = '?';
    try {
      const b = new Uint8Array(await readAllBytes(file, 16));
      const ascii = Array.from(b, c => String.fromCharCode(c)).join('');
      if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) actual = 'JPEG';
      else if (b[0] === 0x89 && ascii.slice(1, 4) === 'PNG') actual = 'PNG';
      else if (ascii.slice(4, 8) === 'ftyp') actual = /hei|mif1|msf1|hevc/i.test(ascii.slice(8, 12)) ? 'HEIC' : /avif|avis/i.test(ascii.slice(8, 12)) ? 'AVIF' : 'ftyp:' + ascii.slice(8, 12);
      else if (ascii.slice(0, 4) === 'RIFF' && ascii.slice(8, 12) === 'WEBP') actual = 'WebP';
      else actual = Array.from(b.slice(0, 4), c => c.toString(16).padStart(2, '0')).join('');
    } catch (error) { actual = `unreadable[${error.detail || error.name || '?'}]`; }
    return `${file.type || '?'} / ${lang === 'en' ? 'actual' : '실제'}: ${actual} / ${(file.size / 1048576).toFixed(1)}MB`;
  }
  async function toJpeg(file) {
    const url = URL.createObjectURL(file);
    try {
      // 먼저 <img> 로 읽고, 안 되면 createImageBitmap 으로 한 번 더 시도한다. 둘 다 안 되면 브라우저가 못 여는 형식(HEIC 등)이다.
      let image = null;
      try {
        image = new Image();
        image.src = url;
        await image.decode();
      } catch {
        image = null;
        try { image = await createImageBitmap(file); } catch { image = null; }
        if (!image) {
          // Safari 에서 Blob 주소로 읽기가 안 되는 경우를 위해 FileReader(data 주소)로 한 번 더 시도한다
          try {
            const dataUrl = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(file); });
            const viaData = new Image();
            viaData.src = dataUrl;
            await viaData.decode();
            image = viaData;
          } catch { image = null; }
        }
        if (!image) {
          // 마지막 방법: 내용을 메모리로 복사한 뒤 그 복사본에서 읽는다
          try { image = await createImageBitmap(new Blob([await readAllBytes(file)], { type: file.type || 'image/jpeg' })); } catch { image = null; }
        }
      }
      if (!image) {
        const info = await describeFile(file);
        throw new Error(t(info.includes('unreadable') || file.size === 0 ? 'photoUnreadable' : 'photoDecodeFail', info));
      }
      const srcW = image.naturalWidth || image.width, srcH = image.naturalHeight || image.height;
      const maxSide = 1600;
      const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(srcW * scale));
      canvas.height = Math.max(1, Math.round(srcH * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const encode = quality => new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      let blob = await encode(.82);
      if (blob?.size > 4 * 1024 * 1024) blob = await encode(.65);
      if (!blob || blob.size > 4 * 1024 * 1024) throw new Error(t('resizeFail'));
      return blob;
    } finally { URL.revokeObjectURL(url); }
  }

  $('loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    $('loginError').textContent = '';
    const button = $('loginForm').querySelector('button');
    button.disabled = true;
    try {
      const response = await fetch('/api/hub/account-login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: $('loginEmail').value, password: $('loginPassword').value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || t('loginFail'));
      sessionStorage.setItem(tokenKey, data.hubToken);
      if (window.wolkoCheckPasswordReset) window.wolkoCheckPasswordReset();
      $('loginPassword').value = '';
      await loadData();
    } catch (error) { $('loginError').textContent = error.message; }
    finally { button.disabled = false; }
  });

  document.querySelectorAll('input[name="useType"]').forEach(input => input.addEventListener('change', () => {
    updateReady();
    if (input.checked && input.value === 'ministry') $('purposeNote').focus({ preventScroll: false });
  }));
  $('purposeNote').addEventListener('input', () => { updateReady(); scheduleDraftSave(); });
  $('chargeOptions').addEventListener('change', () => { updateReady(); scheduleDraftSave(); });
  $('vehicleSelect').addEventListener('change', () => { updateReady(); scheduleDraftSave(); });
  $('splitNote').addEventListener('input', () => { splitManual = null; renderCost(); scheduleDraftSave(); });
  $('tripDate').addEventListener('change', () => { loadCostRates(tripDay()); renderCost(); scheduleDraftSave(); });
  $('splitMinus').addEventListener('click', () => { splitManual = Math.max(2, splitPeople() - 1); renderCost(); });
  $('splitPlus').addEventListener('click', () => { splitManual = Math.min(30, splitPeople() + 1); renderCost(); });
  document.querySelectorAll('input[name="useType"]').forEach(input => input.addEventListener('change', scheduleDraftSave));
  /* ── 계기판 숫자 자동 인식: 사진을 고르면 서버(Claude 이미지 인식)가 주행거리를 읽어 칸에 제안한다. 항상 수정 가능하고, 읽지 못하면 직접 입력한다. ── */
  let tripAuto = null; // 자동 계산으로 채운 총 거리 — 사용자가 직접 고쳤으면 덮어쓰지 않는다
  const odoField = which => $(which === 'before' ? 'odoBefore' : 'odoAfter');
  const odoHint = which => $(which === 'before' ? 'odoBeforeHint' : 'odoAfterHint');
  const odoValue = which => { const v = odoField(which).value.trim(); const n = Number(v); return v !== '' && Number.isInteger(n) && n >= 0 && n <= 2000000 ? n : null; };
  function syncTripFromOdometers() {
    const before = odoValue('before'), after = odoValue('after');
    if (before === null || after === null) return;
    if (after < before) { $('tripAutoHint').textContent = t('odoOrder'); return; }
    const km = after - before;
    const current = $('tripKm').value.trim();
    if (km <= 5000 && (current === '' || current === tripAuto)) {
      $('tripKm').value = String(km); tripAuto = String(km);
      $('tripAutoHint').textContent = t('tripAuto', km.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR'));
      updateReady(); scheduleDraftSave();
    }
  }
  const odoAutoValue = { before: null, after: null };   // 사진에서 자동으로 채운 값(직접 고치지 않았을 때만 사진을 지우면 같이 비운다)
  async function recognizeOdometer(which, blob) {
    const hint = odoHint(which);
    hint.textContent = t('odoReading');
    try {
      const response = await fetch('/api/car/odometer', { method: 'POST', headers: { ...headers(), 'Content-Type': 'image/jpeg' }, body: blob });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.odometer == null) {
        const why = data.reason ? ` (${data.reason}${data.detail ? ' · ' + data.detail : ''}${data.colo ? ' · ' + data.colo : ''})` : (!response.ok ? ` (${response.status})` : '');
        hint.textContent = data.note || (data.error ? data.error + why : t('odoFail') + why);
        return;
      }
      if (!odoField(which).value.trim()) { odoField(which).value = String(data.odometer); odoAutoValue[which] = String(data.odometer); }
      hint.textContent = t('odoAuto', Number(data.odometer).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR'));
      syncTripFromOdometers();
    } catch (error) { hint.textContent = t('odoFail') + ' (network)'; }
  }
  ['before', 'after'].forEach(which => odoField(which).addEventListener('input', () => { odoAutoValue[which] = null; odoHint(which).textContent = ''; syncTripFromOdometers(); }));

  // 운행 전·후 사진 칸 — 둘 다 선택 사항이라 없어도 저장된다.
  const photoSlots = {
    before: { input: 'photoInput', button: 'photoButton', uploadInput: 'photoUploadInput', uploadButton: 'photoUploadButton', preview: 'photoPreview', time: 'photoTime', get blob() { return photoBlob; }, set blob(v) { photoBlob = v; }, get url() { return previewUrl; }, set url(v) { previewUrl = v; }, trackTime: true },
    after: { input: 'photoAfterInput', button: 'photoAfterButton', uploadInput: 'photoAfterUploadInput', uploadButton: 'photoAfterUploadButton', preview: 'photoAfterPreview', time: 'photoAfterTime', get blob() { return photoAfterBlob; }, set blob(v) { photoAfterBlob = v; }, get url() { return previewAfterUrl; }, set url(v) { previewAfterUrl = v; }, trackTime: false },
  };
  Object.entries(photoSlots).forEach(([which, slot]) => {
    // 카메라로 찍기(capture)와 사진 올리기(갤러리·파일)는 같은 처리를 거친다
    $(slot.button).addEventListener('click', () => $(slot.input).click());
    $(slot.uploadButton).addEventListener('click', () => $(slot.uploadInput).click());
    [slot.input, slot.uploadInput].forEach(id => $(id).addEventListener('change', async () => {
      const file = $(id).files?.[0];
      if (!file) return;
      $('formError').textContent = '';
      $(slot.button).disabled = true;
      $(slot.uploadButton).disabled = true;
      slot.blob = null;
      try {
        const exifDate = await readExifDate(file);
        if (PHOTO_AGE_CHECK) {
          if (exifDate && (exifDate.getTime() < Date.now() - PHOTO_MAX_AGE_MS || exifDate.getTime() > Date.now() + 5 * 60_000)) {
            throw new Error(t('photoDiff'));
          }
          if (!exifDate && file.lastModified && file.lastModified < Date.now() - PHOTO_MAX_AGE_MS) {
            throw new Error(t('photoOld'));
          }
        }
        slot.blob = await toJpeg(file);
        if (slot.trackTime) photoTakenAt = exifDate?.toISOString() || null;
        if (slot.url) URL.revokeObjectURL(slot.url);
        slot.url = URL.createObjectURL(slot.blob);
        $(slot.preview).src = slot.url;
        $(slot.preview).hidden = false;
        $(slot.time).textContent = exifDate ? t('photoTaken', formatTime(exifDate)) : t('photoNoTime');
        uploadDraftPhoto(which, slot.blob);
        recognizeOdometer(which, slot.blob);
      } catch (error) {
        $('formError').textContent = error.message || t('photoReadFail');
        $(slot.preview).hidden = true;
        $(slot.time).textContent = '';
        $(slot.input).value = '';
        $(slot.uploadInput).value = '';
      } finally {
        $(slot.button).disabled = false;
        $(slot.uploadButton).disabled = false;
      }
      updateReady();
    }));
  });
  // 사진 우상단 × — 화면의 사진을 지우고, 임시 저장된 사진도 서버에서 지운다
  Object.entries(photoSlots).forEach(([which, slot]) => {
    $(which === 'before' ? 'photoRemove' : 'photoAfterRemove').addEventListener('click', async () => {
      slot.blob = null;
      if (slot.url) URL.revokeObjectURL(slot.url);
      slot.url = null;
      $(slot.preview).removeAttribute('src');
      $(slot.preview).hidden = true;
      $(slot.time).textContent = '';
      $(slot.input).value = '';
      $(slot.uploadInput).value = '';
      if (which === 'before') photoTakenAt = null;
      if (odoAutoValue[which] !== null && odoField(which).value === odoAutoValue[which]) { odoField(which).value = ''; syncTripFromOdometers(); }
      odoAutoValue[which] = null;
      odoHint(which).textContent = '';
      $('formError').textContent = '';
      updateReady();
      try { await fetch(`/api/car/usage-draft?photo=${which}`, { method: 'DELETE', headers: headers() }); scheduleDraftSave(); } catch { /* 화면은 이미 비웠다 */ }
    });
  });
  $('tripKm').addEventListener('input', () => { updateReady(); scheduleDraftSave(); });
  $('tollKrw').addEventListener('input', () => { $('formError').textContent = tollValue() === null ? t('tollNeeded') : ''; updateReady(); scheduleDraftSave(); });
  $('draftClear').addEventListener('click', async () => {
    if (!confirm(t('draftClearAsk'))) return;
    clearTimeout(draftTimer);
    try { await fetch('/api/car/usage-draft', { method: 'DELETE', headers: headers() }); } catch { /* 아래에서 화면은 비운다 */ }
    showDraftNote(null);
    resetForm();
  });

  $('usageForm').addEventListener('submit', async event => {
    event.preventDefault();
    if ($('saveButton').disabled) { $('formError').textContent = document.querySelector('input[name="useType"]:checked')?.value === 'ministry' && !chargeValue() ? t('chargeNeeded') : t('tripKmNeeded'); return; }
    $('formError').textContent = '';
    $('saveButton').disabled = true;
    $('saveButton').textContent = t('saving');
    try {
      const form = new FormData();
      form.append('vehicleId', $('vehicleSelect').value);
      form.append('useType', document.querySelector('input[name="useType"]:checked').value);
      form.append('purpose', $('purposeNote').value.trim());
      if (chargeValue()) form.append('chargeAccount', chargeValue());
      form.append('tripKm', $('tripKm').value.trim());
      if (tollValue()) form.append('tollKrw', String(tollValue()));
      form.append('tripDate', tripDay());
      if (document.querySelector('input[name="useType"]:checked').value === 'personal' && $('splitNote').value.trim()) { form.append('splitNote', $('splitNote').value.trim()); form.append('splitCount', String(splitPeople())); }
      if (odoValue('before') !== null) form.append('odometerBefore', String(odoValue('before')));
      if (odoValue('after') !== null) form.append('odometerAfter', String(odoValue('after')));
      if (photoBlob) {
        form.append('photo', photoBlob, 'vehicle-before.jpg');
        if (photoTakenAt) { form.append('photoTakenAt', photoTakenAt); form.append('timeSource', 'exif'); }
      }
      if (photoAfterBlob) form.append('photoAfter', photoAfterBlob, 'vehicle-after.jpg');
      const response = await fetch('/api/car/usage', { method: 'POST', headers: headers(), body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || t('saveFail'));
      entries.unshift(data.entry);
      refreshEntries();   // 이번 기록으로 앞의 빈 기록 금액이 계산될 수 있다
      clearTimeout(draftTimer);
      showDraftNote(null);   // 서버가 임시본을 지웠다
      renderEntries();
      photoBlob = null;
      photoTakenAt = null;
      photoAfterBlob = null;
      $('photoInput').value = '';
      $('photoAfterInput').value = '';
      $('photoUploadInput').value = '';
      $('photoAfterUploadInput').value = '';
      $('photoPreview').hidden = true;
      $('photoAfterPreview').hidden = true;
      $('photoAfterTime').textContent = '';
      $('photoTime').textContent = t('saved');
      $('tripKm').value = ''; $('tollKrw').value = '';
      $('splitNote').value = ''; splitManual = null;
      ['odoBefore', 'odoAfter'].forEach(id => { $(id).value = ''; }); ['odoBeforeHint', 'odoAfterHint', 'tripAutoHint'].forEach(id => { $(id).textContent = ''; });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (previewAfterUrl) URL.revokeObjectURL(previewAfterUrl);
      previewUrl = null;
      previewAfterUrl = null;
    } catch (error) { $('formError').textContent = error.message; }
    finally { $('saveButton').textContent = t('save'); updateReady(); }
  });

  // ── 관리: 체크한 기록만 수정 · 삭제 (마스터 전용) ──
  $('manageBtn').addEventListener('click', () => { manageMode = !manageMode; selected.clear(); renderEntries(); });
  $('selectAll').addEventListener('change', () => { if ($('selectAll').checked) entries.forEach(e => selected.add(e.id)); else selected.clear(); renderEntries(); });
  async function bulk(method, body) {
    const response = await fetch('/api/car/usage', { method, headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || t('saveFail'));
    return data;
  }
  $('delSelBtn').addEventListener('click', async () => {
    const ids = [...selected];
    if (!ids.length || !confirm(t('delSelConfirm', ids.length))) return;
    $('formError').textContent = '';
    try {
      let total = 0;
      for (let i = 0; i < ids.length; i += 50) { const data = await bulk('DELETE', { ids: ids.slice(i, i + 50) }); total += data.count; }
      entries = entries.filter(e => !selected.has(e.id));
      selected.clear();
      renderEntries();
      $('photoTime').textContent = t('deleted', total);
    } catch (error) { $('formError').textContent = error.message; }
  });
  $('editSelBtn').addEventListener('click', () => {
    if (!selected.size) return;
    const v = $('editVehicle'); v.replaceChildren(new Option(t('keepAsIs'), ''));
    [...$('vehicleSelect').options].filter(o => o.value).forEach(o => v.add(new Option(o.text, o.value)));
    const c = $('editCharge'); c.replaceChildren(new Option(t('keepAsIs'), ''));
    chargeAccounts.forEach(a => c.add(new Option(chargeName(a.id), a.id)));
    $('editUse').value = ''; $('editError').textContent = '';
    $('editHelp').textContent = t('editHelp', selected.size);
    $('editDialog').hidden = false;
  });
  $('editCancel').addEventListener('click', () => { $('editDialog').hidden = true; });
  $('editDialog').addEventListener('click', event => { if (event.target === $('editDialog')) $('editDialog').hidden = true; });
  $('editSave').addEventListener('click', async () => {
    const vehicleId = $('editVehicle').value, useType = $('editUse').value, chargeAccount = $('editCharge').value;
    if (!vehicleId && !useType && !chargeAccount) { $('editError').textContent = t('editNothing'); return; }
    $('editSave').disabled = true;
    try {
      const data = await bulk('PATCH', { ids: [...selected], ...(vehicleId ? { vehicleId } : {}), ...(useType ? { useType } : {}), ...(chargeAccount ? { chargeAccount } : {}) });
      data.entries.forEach(updated => { const i = entries.findIndex(e => e.id === updated.id); if (i >= 0) entries[i] = updated; });
      refreshEntries();   // 개인용으로 바뀐 기록의 자동 계산 금액도 다시 받는다
      $('editDialog').hidden = true;
      renderEntries();
      $('photoTime').textContent = t('edited', data.count);
    } catch (error) { $('editError').textContent = error.message; }
    finally { $('editSave').disabled = false; }
  });
  $('closePhoto').addEventListener('click', closePhoto);
  $('photoDialog').addEventListener('click', event => { if (event.target === $('photoDialog')) closePhoto(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { if (!$('photoDialog').hidden) closePhoto(); else if (!$('editDialog').hidden) $('editDialog').hidden = true; } });
  $('printQrButton')?.addEventListener('click', () => window.print());
  $('langKoBtn').addEventListener('click', () => setLang('ko'));
  $('langEnBtn').addEventListener('click', () => setLang('en'));
  applyLang();
  loadData().catch(error => showLogin(error.message));
})();
