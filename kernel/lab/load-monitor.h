#pragma once
#include "load-analysis.h"
#include <condition_variable>
#include <memory>
#include <mutex>
#include <thread>

namespace transfer {
// Session-local observer. The simulation never waits for an LP. Only the
// latest pending snapshot is kept, and no result crosses a contact change.
class Monitor {
    struct Input {
        Support body;
        Sensors sense;
        V force;
        int point,step,epoch;
        Input(const Support& a,const Sensors& s,V f,int p,int t,int e):
            body(a),sense(s),force(f),point(p),step(t),epoch(e){
            // Boundary impulses were captured by Sensors on the solver thread.
            body.tail=nullptr;body.cloth=nullptr;body.garment=nullptr;
            body.contacts.clear();
        }
    };
    struct Output {
        Report current{},released{};
        int step=0,epoch=-1;
    };
    std::mutex mutex;
    std::condition_variable ready;
    std::unique_ptr<Input> pending;
    Output complete;
    std::thread worker;
    bool stop=false,running=false;
    int epoch=0,sent=-24,held=-1,pose=-1,flags=0;
    unsigned long long mask=0;
    void run(){
        for(;;){
            std::unique_ptr<Input> job;
            {
                std::unique_lock<std::mutex> lock(mutex);
                ready.wait(lock,[&]{return stop||pending;});
                if(stop)return;
                job=std::move(pending);
            }
            const auto& x=*job;
            Output out;
            out.epoch=x.epoch;out.step=x.step;
            out.current=evaluate(x.body,x.sense,x.point,x.force);
            if(x.point>=0)out.released=evaluate(x.body,x.sense);
            std::lock_guard<std::mutex> lock(mutex);
            complete=out;
        }
    }
public:
    Sensors meter;
    ~Monitor(){
        if(!worker.joinable())return;
        {std::lock_guard<std::mutex> lock(mutex);stop=true;}
        ready.notify_one();
        worker.join();
    }
    void off(){
        if(!running)return;
        running=false;meter={};epoch++;sent=-24;
        std::lock_guard<std::mutex> lock(mutex);
        pending.reset();
    }
    void sample(const Support& a,int tick,int id,int point,V force){
        unsigned long long bits=0;
        for(auto& p:meter.pads)bits|=1ull<<p.index;
        int mode=(a.activation>0)+2*(a.assist.x>1e-6)+4*meter.impact+
            8*a.posture.current+32*int(a.posture.busy);
        bool event=!running||held!=id||pose!=a.posture.wanted||mode!=flags||bits!=mask;
        if(!event&&tick-sent<24)return;
        if(event)++epoch;
        held=id;pose=a.posture.wanted;mask=bits;flags=mode;running=true;
        if(!worker.joinable())worker=std::thread(&Monitor::run,this);
        auto job=std::make_unique<Input>(a,meter,force,id<0?-1:point,tick,epoch);
        sent=tick;
        {std::lock_guard<std::mutex> lock(mutex);pending=std::move(job);}
        ready.notify_one();
    }
    void print(int tick){
        Output out;
        if(running){
            std::lock_guard<std::mutex> lock(mutex);
            if(complete.epoch==epoch&&tick-complete.step<=48)out=complete;
        }
        const auto& d=out.current;
        std::cout<<" "<<d.state<<" "<<d.from<<" "<<d.to<<" "<<d.measured<<" "<<d.received
            <<" "<<d.geometric<<" "<<d.minimum<<" "<<d.maximum<<" "<<d.available<<" "<<d.request
            <<" "<<out.step<<" "<<meter.filtered[Feet]<<" "<<meter.filtered[Knees]
            <<" "<<meter.filtered[Hip]<<" "<<meter.filtered[Hands]
            <<" "<<out.released.state<<" "<<out.released.minimum;
    }
};
}
