#pragma once
// Battery V, abs(A), inverter C minus thermal twin C, R0 ohms,
// irradiance W/m2, PV kW, panel C, soiling fraction.
namespace shams {
static const char* const labels[] = {"NORMAL","PV_SOILING","INVERTER_OVERHEAT","BATTERY_DEGRADATION","OVERLOAD_SHORT","SENSOR_FAULT"};
struct Node { float split, confidence; short left,right; signed char feature,label; };
static const Node nodes[] = {
{76.75505256652832f,0.16666666666666669f,1,26,0,0},
{0.3912994712591171f,0.2f,2,25,7,0},
{0.03573054075241089f,0.24982966159436748f,3,22,3,0},
{2.6882530450820923f,0.33333333333333337f,4,19,2,0},
{93.76635360717773f,0.4939271255060729f,5,12,1,0},
{5.105522632598877f,0.9165217391304348f,6,9,5,0},
{1.9613974690437317f,0.9698736637512148f,7,8,2,0},
{-2.0f,0.9818913480885313f,-1,-1,-2,0},
{-2.0f,0.6285714285714286f,-1,-1,-2,0},
{59.344940185546875f,0.5371900826446281f,10,11,1,4},
{-2.0f,1.0f,-1,-1,-2,0},
{-2.0f,1.0f,-1,-1,-2,4},
{103.15102767944336f,0.9580615097856477f,13,16,1,4},
{374.3520574569702f,0.6271186440677966f,14,15,4,4},
{-2.0f,0.9772727272727273f,-1,-1,-2,0},
{-2.0f,1.0f,-1,-1,-2,4},
{-2.033424735069275f,0.9989528795811519f,17,18,2,4},
{-2.0f,0.9444444444444444f,-1,-1,-2,4},
{-2.0f,1.0f,-1,-1,-2,4},
{3.686193108558655f,0.9972144846796658f,20,21,2,2},
{-2.0f,0.8333333333333334f,-1,-1,-2,2},
{-2.0f,1.0f,-1,-1,-2,2},
{0.03991570137441158f,0.9963735267452403f,23,24,3,3},
{-2.0f,0.7333333333333333f,-1,-1,-2,3},
{-2.0f,1.0f,-1,-1,-2,3},
{-2.0f,1.0f,-1,-1,-2,1},
{-2.0f,1.0f,-1,-1,-2,5},
};
inline int predict(const float* x, float* confidence=nullptr) {
    const Node *n=nodes;
    while(n->feature>=0) n=nodes+(x[n->feature]<=n->split?n->left:n->right);
    if(confidence) *confidence=n->confidence;
    return n->label;
}
}
