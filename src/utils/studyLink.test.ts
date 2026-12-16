import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { StudyDeskState } from '../types/study';
import { resolveStudyLink, searchStudyDesk } from './studyLogic';

const data = {
  progress: {lastLectureNumber:4,lastRecordingName:'Part A',lastVideoSeconds:123},
  lectures: [{lectureNumber:4,status:'imported',assets:{recordings:[{name:'Part A'},{name:'Part B'}]},
    topicCards:[{id:'shift', title:'Shift evidence',timestamp:'02:15',recordingName:'Part B',timestampVerified:true,linkedRuleId:'MSS'}],
    detailedNotesRaw:'',translationLines:[{timestamp:'05:03',text:'return evidence',recordingName:'Part A',timestampVerified:false}]}],
  rules:[],openQuestions:[],glossary:[],
} as unknown as StudyDeskState;
test('search preserves the card, target recording and verified seek, including 00:00', () => {
  const [found] = searchStudyDesk(data,'Part B');
  assert.equal(found.recordingName,'Part B');
  assert.equal(found.timestampVerified,true);
  assert.deepEqual(resolveStudyLink(data,found),{seconds:135, recordingName:'Part B', missing:false, resetPosition:true, cardId:'shift',ruleId:'MSS'});
  assert.equal(resolveStudyLink(data,{...found,timestamp:'00:00'})?.seconds,0);
  assert.deepEqual(resolveStudyLink(data,{...found,recordingName:undefined}),resolveStudyLink(data,found));
});
test('unverified, malformed or missing recording links do not seek the wrong video', () => {
  const [card,line] = searchStudyDesk(data,'evidence');
  assert.equal(line.timestampVerified,false);
  assert.equal(resolveStudyLink(data,line)?.seconds,null);
  assert.equal(resolveStudyLink(data,line)?.resetPosition,false);
  const uncertain = resolveStudyLink(data,{...card,timestampVerified:false});
  assert.equal(uncertain?.seconds,null);
  assert.equal(uncertain?.recordingName,'Part A');
  assert.equal(uncertain?.resetPosition,false);
  assert.equal(uncertain?.cardId,'shift');
  assert.equal(resolveStudyLink(data,{...card,timestamp:'3:69'})?.seconds,null);
  const missing = resolveStudyLink(data,{...card,recordingName:'Part C'});
  assert.equal(missing?.missing,true);
  assert.equal(missing?.seconds,null);
  assert.equal(missing?.recordingName,'Part A');
});
test('multi-recording search never guesses a recording or reuses a stale card link', () => {
  const [card,line] = searchStudyDesk(data,'evidence');
  const unnamed = resolveStudyLink(data,{...line,recordingName:undefined,timestampVerified:true});
  assert.equal(unnamed?.seconds,null);
  assert.equal(unnamed?.resetPosition,false);
  const stale = resolveStudyLink(data,{...card,recordingName:'Part A'});
  assert.equal(stale?.seconds,null);
  assert.equal(stale?.recordingName,'Part A');
  assert.equal(resolveStudyLink(data,{...card,targetCardId:'removed'})?.seconds,null);
  const duplicate = {...data,lectures:data.lectures.map(l=>({...l,assets:{...l.assets,
    recordings:[...l.assets.recordings!, l.assets.recordings![1]]}}))};
  assert.equal(resolveStudyLink(duplicate,card)?.seconds,null);
  assert.equal(resolveStudyLink(data,{...card,timestamp:'00:05 – 00:08'})?.seconds,5);
  assert.equal(resolveStudyLink(data,{...card,timestamp:'00:05 – unknown'})?.seconds,null);
});
