# Ovoz modellarini solishtirish

Ovoz fayllari gitga kirmaydi: ular loyihaning `aktivlar/audio` papkasida (`<papka>`).

1. `node pipeline/audio/lines.ts <papka>/lines.tsv`: o'yin matnlaridan 20 gap (amaldagi lotinda, asrlar raqamda).
2. Har model shu 20 gapni `<papka>/<model>/<model>_<kalit>.wav` qilib o'qiydi, `tools/gpu.py` orqali.
3. `python pipeline/audio/score.py <papka>/lines.tsv <papka>/<model> <model>`: nutqni taniydigan mahalliy model
   qanchalik tushunganini o'lchaydi (belgi xatosi ulushi). `UZTTS` muhit o'zgaruvchisi `uztts` paketi turgan
   papkani ko'rsatsin: sonlar ikkala tomonda so'z bilan yoziladi. Ovozning tabiiyligini faqat quloq baholaydi.

## Holat (2026-12-27)

| Model                                                     | Og'irliklari bor | Belgi xatosi |
| --------------------------------------------------------- | ---------------- | ------------ |
| `aisha-org/navoiy-tts` (CosyVoice2 asosida)               | bor              | 4,6 %        |
| `Anadilorg/Anadil_Uzbek_TTS`                              | yo'q             | o'lchanmadi  |
| `MuzaffarSharofitdinov/mms-tts-uzbek-girl-voice_cyrillic` | yo'q             | o'lchanmadi  |
| `Abduqayum/uzbek-tts-natural-speech-chatterbox`           | yo'q             | o'lchanmadi  |

Qisqa nomlar (masalan "Chig'atoy darvozasi") yomon tanildi: ovozli hikoyada joy nomi gap ichida aytilsin.
