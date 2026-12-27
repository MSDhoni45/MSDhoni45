#pragma once
// Says how much the last two seconds sound like "Hey Jarvis". One piece is 1280 samples at 16,000 Hz.
int spot_open(const char *folder);
void spot_reset(void);
float spot_push(const short *piece);
const char *spot_trouble(void);
