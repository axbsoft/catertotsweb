// CaterTots mascot stickers for the support chat — fun, on-brand reactions staff and
// parents can send. Each id is stable (stored in the message), so renaming a label never
// breaks past messages. Add a sticker by dropping a PNG in
// src/assets/images/mascot/stickers/ and registering it here.
import happy from '../src/assets/images/mascot/stickers/happy.png';
import thumbsup from '../src/assets/images/mascot/stickers/thumbsup.png';
import thinking from '../src/assets/images/mascot/stickers/thinking.png';
import sad from '../src/assets/images/mascot/stickers/sad.png';
import angry from '../src/assets/images/mascot/stickers/angry.png';
import surprised from '../src/assets/images/mascot/stickers/surprised.png';
import sleepy from '../src/assets/images/mascot/stickers/sleepy.png';
import love from '../src/assets/images/mascot/stickers/love.png';
import confused from '../src/assets/images/mascot/stickers/confused.png';
import crying from '../src/assets/images/mascot/stickers/crying.png';
import serving from '../src/assets/images/mascot/stickers/serving.png';
import whisk from '../src/assets/images/mascot/stickers/whisk.png';
import yum from '../src/assets/images/mascot/stickers/yum.png';
import idea from '../src/assets/images/mascot/stickers/idea.png';
import meh from '../src/assets/images/mascot/stickers/meh.png';
import wave from '../src/assets/images/mascot/stickers/wave.png';
import oops from '../src/assets/images/mascot/stickers/oops.png';
import please_ from '../src/assets/images/mascot/stickers/please.png';
import celebrate from '../src/assets/images/mascot/stickers/celebrate.png';
import shrug from '../src/assets/images/mascot/stickers/shrug.png';

export interface MascotSticker { id: string; label: string; src: string; }

export const MASCOT_STICKERS: MascotSticker[] = [
  { id: 'happy', label: 'Happy', src: happy },
  { id: 'thumbsup', label: 'Thumbs up', src: thumbsup },
  { id: 'love', label: 'Love it', src: love },
  { id: 'celebrate', label: 'Celebrate', src: celebrate },
  { id: 'yum', label: 'Yum', src: yum },
  { id: 'wave', label: 'Hi', src: wave },
  { id: 'idea', label: 'Idea', src: idea },
  { id: 'thinking', label: 'Thinking', src: thinking },
  { id: 'confused', label: 'Confused', src: confused },
  { id: 'surprised', label: 'Surprised', src: surprised },
  { id: 'oops', label: 'Oops', src: oops },
  { id: 'shrug', label: 'Shrug', src: shrug },
  { id: 'meh', label: 'Meh', src: meh },
  { id: 'sad', label: 'Sad', src: sad },
  { id: 'crying', label: 'Crying', src: crying },
  { id: 'angry', label: 'Grr', src: angry },
  { id: 'please', label: 'Please', src: please_ },
  { id: 'sleepy', label: 'Sleepy', src: sleepy },
  { id: 'serving', label: 'Served', src: serving },
  { id: 'whisk', label: 'Cooking', src: whisk },
];

export const stickerById = (id: string): MascotSticker | undefined =>
  MASCOT_STICKERS.find(s => s.id === id);
