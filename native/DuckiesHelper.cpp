#define NOMINMAX
#include <windows.h>
#include <mmdeviceapi.h>
#include <endpointvolume.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Data.Json.h>
#include <winrt/Windows.Storage.Streams.h>
#include <winrt/Windows.Security.Cryptography.h>
#include <winrt/Windows.Media.Control.h>
#include <winrt/Windows.UI.Notifications.Management.h>
#include <winrt/Windows.UI.Notifications.h>
#include <winrt/Windows.ApplicationModel.h>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cwctype>
#include <string>
#include <vector>
#include <iostream>
#include <mutex>
#include <thread>
#include <deque>
#include <unordered_set>
#include <cmath>
using namespace winrt;
using namespace Windows::Foundation;
using namespace Windows::Data::Json;
using namespace Windows::Media::Control;
using namespace Windows::UI::Notifications;
using namespace Windows::UI::Notifications::Management;
using namespace Windows::Storage::Streams;
using Manager=GlobalSystemMediaTransportControlsSessionManager;
using Session=GlobalSystemMediaTransportControlsSession;
using Status=GlobalSystemMediaTransportControlsSessionPlaybackStatus;
using namespace std::chrono_literals;
using Clock=std::chrono::steady_clock;
using Text=std::wstring;
using namespace std::string_literals;

// Only the serial worker touches COM state or stdout. Callbacks coalesce wakeups.
enum Dirty : unsigned {volume=1, endpoint=2, roster=4, metadata=8, timeline=16, toast=32, input=64};
struct Inbox {
    HANDLE wake=CreateEvent(nullptr,FALSE,FALSE,nullptr);
    std::atomic<unsigned> dirty{0};
    std::mutex lock;
    std::deque<std::string> commands;
    void signal(unsigned flag){dirty.fetch_or(flag);SetEvent(wake);}
};
Inbox& box(){static auto q=new Inbox;return *q;}
void stdinLoop(){
    std::string line;
    while(std::getline(std::cin,line)){
        if(line=="exit")break;
        if(line.size()>128)continue;
        std::lock_guard guard(box().lock);
        auto& q=box().commands;
        if(q.size()<128)q.push_back(line);
        box().signal(input);
    }
    std::lock_guard guard(box().lock);
    box().commands.push_back("exit");box().signal(input);
}
void send(JsonObject const& o, hstring const& type){
    o.SetNamedValue(L"type",JsonValue::CreateStringValue(type));
    std::cout<<to_string(o.Stringify())<<std::endl;
}
void str(JsonObject const& o,const wchar_t* k,hstring const& x){o.SetNamedValue(k,JsonValue::CreateStringValue(x));}
void num(JsonObject const& o,const wchar_t* k,double x){o.SetNamedValue(k,JsonValue::CreateNumberValue(x));}
void flag(JsonObject const& o,const wchar_t* k,bool x){o.SetNamedValue(k,JsonValue::CreateBooleanValue(x));}
void state(const wchar_t* key,const wchar_t* value){
    JsonObject o;str(o,L"component",key);str(o,L"status",value);send(o,L"status");
}
template<typename T> auto waitFor(T op){
    if(op.wait_for(2s)==AsyncStatus::Started){op.Cancel();throw hresult_error(E_ABORT);}
    return op.GetResults();
}
struct AudioEvents : implements<AudioEvents,IAudioEndpointVolumeCallback,IMMNotificationClient> {
    HRESULT __stdcall OnNotify(PAUDIO_VOLUME_NOTIFICATION_DATA) noexcept override {box().signal(volume);return S_OK;}
    HRESULT __stdcall OnDefaultDeviceChanged(EDataFlow flow, ERole role, LPCWSTR) noexcept override {
        if(flow==eRender&&role==eMultimedia)box().signal(endpoint);return S_OK;
    }
    HRESULT __stdcall OnDeviceAdded(LPCWSTR) noexcept override {return S_OK;}
    HRESULT __stdcall OnDeviceRemoved(LPCWSTR) noexcept override {return S_OK;}
    HRESULT __stdcall OnDeviceStateChanged(LPCWSTR,DWORD) noexcept override {return S_OK;}
    HRESULT __stdcall OnPropertyValueChanged(LPCWSTR,const PROPERTYKEY) noexcept override {return S_OK;}
};
struct Audio {
    com_ptr<IMMDeviceEnumerator> devices;
    com_ptr<IAudioEndpointVolume> control;
    com_ptr<AudioEvents> events=make_self<AudioEvents>();
    int level=-1;BOOL muted=FALSE;bool subscribed=false;
    void detach(){
        if(control&&subscribed)control->UnregisterControlChangeNotify(events.get());
        subscribed=false;control=nullptr;
    }
    ~Audio(){detach();if(devices)devices->UnregisterEndpointNotificationCallback(events.get());}
    void bind(){
        detach();
        if(!devices){
            check_hresult(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(devices.put())));
            devices->RegisterEndpointNotificationCallback(events.get());
        }
        com_ptr<IMMDevice> device;
        check_hresult(devices->GetDefaultAudioEndpoint(eRender,eMultimedia,device.put()));
        check_hresult(device->Activate(__uuidof(IAudioEndpointVolume),CLSCTX_INPROC_SERVER,nullptr,control.put_void()));
        subscribed=SUCCEEDED(control->RegisterControlChangeNotify(events.get()));
        state(L"volume",subscribed?L"events":L"fallback");
    }
    void read(){
        float v;BOOL m;
        check_hresult(control->GetMasterVolumeLevelScalar(&v));check_hresult(control->GetMute(&m));
        int n=std::lround(100*v);
        if(level==n&&muted==m)return;
        JsonObject o;num(o,L"level",n);flag(o,L"muted",m);flag(o,L"initial",level<0);
        level=n;muted=m;send(o,L"volume");
    }
};
struct Notifications {
    UserNotificationListener listener{nullptr};
    UserNotificationListener::NotificationChanged_revoker events;
    std::unordered_set<uint32_t> seen;
    bool enabled=false,primed=false,subscribed=false,asked=false;
    Clock::time_point due{};
    void toggle(bool on){
        if(enabled==on)return;
        events.revoke();listener=nullptr;seen.clear();enabled=on;primed=subscribed=false;due={};
        if(!on)state(L"notifications",L"off");
    }
    void push(UserNotification const& n){
        JsonObject o;num(o,L"id",n.Id());
        try{auto app=n.AppInfo();if(app){if(auto d=app.DisplayInfo())str(o,L"app",d.DisplayName());str(o,L"appId",app.AppUserModelId());}}catch(...){}
        auto content=n.Notification();if(!content||!content.Visual())return;
        auto binding=content.Visual().GetBinding(KnownNotificationBindings::ToastGeneric());
        if(!binding)return;
        Text body;bool first=true;
        for(auto const& el:binding.GetTextElements()){
            if(first){str(o,L"title",el.Text());first=false;}
            else{if(!body.empty())body+=L" ";body+=el.Text();}
        }
        str(o,L"body",hstring{body});send(o,L"toast");
    }
    void refresh(){
        if(!listener)listener=UserNotificationListener::Current();
        if(!listener)throw hresult_error(E_FAIL);
        auto access=listener.GetAccessStatus();
        if(access==UserNotificationListenerAccessStatus::Unspecified&&!asked){
            asked=true;
            try{access=waitFor(listener.RequestAccessAsync());}catch(...){}
        }
        if(access!=UserNotificationListenerAccessStatus::Allowed){
            events.revoke();subscribed=primed=false;seen.clear();due=Clock::now()+60s;
            state(L"notifications",access==UserNotificationListenerAccessStatus::Denied?L"denied":L"unspecified");return;
        }
        if(!primed&&!subscribed){
            try{events=listener.NotificationChanged(auto_revoke,[](auto&&,auto&&){box().signal(toast);});subscribed=true;}catch(...){}
        }
        auto list=waitFor(listener.GetNotificationsAsync(NotificationKinds::Toast));
        std::unordered_set<uint32_t> next;
        for(auto const& n:list){
            if(next.insert(n.Id()).second&&primed&&!seen.count(n.Id()))try{push(n);}catch(...){}
        }
        // Track only the current Action Center, never grow with session age.
        seen.swap(next);
        if(!primed)state(L"notifications",subscribed?L"events":L"fallback");
        primed=true;due=Clock::now()+(subscribed?30s:1500ms);
    }
};

bool matches(hstring id,std::initializer_list<const wchar_t*> tokens){
    Text s(id);std::transform(s.begin(),s.end(),s.begin(),::towlower);
    for(auto t:tokens)if(s.find(t)!=Text::npos)return true;
    return false;
}
struct Watch {
    Session s{nullptr};
    Session::PlaybackInfoChanged_revoker play;
    Session::MediaPropertiesChanged_revoker info;
    Session::TimelinePropertiesChanged_revoker time;
};
struct Player {
    Manager mgr{nullptr};
    Manager::SessionsChanged_revoker sessions;
    Manager::CurrentSessionChanged_revoker current;
    std::vector<Watch> watches;
    Session shown{nullptr};
    hstring title,artist,album,app;
    bool stopped=false,playing=false,events=false,hasArt=false;
    Status lastStatus=Status::Closed;
    double sent=-1,duration=-1;
    Clock::time_point then{};
    void connect(){
        if(!mgr){
            mgr=waitFor(Manager::RequestAsync());
            if(!mgr)throw hresult_error(E_FAIL);
            try{
                sessions=mgr.SessionsChanged(auto_revoke,[](auto&&,auto&&){box().signal(roster);});
                current=mgr.CurrentSessionChanged(auto_revoke,[](auto&&,auto&&){box().signal(roster);});
                events=true;
            }catch(...){events=false;}
            state(L"media",events?L"events":L"fallback");
        }
        std::vector<Watch> next;
        for(auto const& s:mgr.GetSessions()){
            Watch w;w.s=s;
            try{
                w.play=s.PlaybackInfoChanged(auto_revoke,[](auto&&,auto&&){box().signal(metadata);});
                w.info=s.MediaPropertiesChanged(auto_revoke,[](auto&&,auto&&){box().signal(metadata);});
                w.time=s.TimelinePropertiesChanged(auto_revoke,[](auto&&,auto&&){box().signal(timeline);});
            }catch(...){events=false;}
            next.push_back(std::move(w));
        }
        watches.swap(next);
    }
    Session choose(){
        for(auto& w:watches)try{if(auto info=w.s.GetPlaybackInfo();info&&info.PlaybackStatus()==Status::Playing)return w.s;}catch(...){}
        for(auto& w:watches)if(matches(w.s.SourceAppUserModelId(),{L"spotify",L"music",L"tidal",L"deezer",L"apple"}))return w.s;
        for(auto& w:watches)try{
            if(!matches(w.s.SourceAppUserModelId(),{L"chrome",L"msedge",L"firefox",L"opera",L"brave"})){
                auto p=waitFor(w.s.TryGetMediaPropertiesAsync());if(p&&!p.Artist().empty())return w.s;
            }
        }catch(...){}
        return mgr.GetCurrentSession();
    }
    static hstring cover(IRandomAccessStreamReference const& ref){
        if(!ref)return {};
        auto stream=waitFor(ref.OpenReadAsync());
        if(!stream||!stream.Size()||stream.Size()>2097152)return {};
        Buffer buf(static_cast<uint32_t>(stream.Size()));
        auto bytes=waitFor(stream.ReadAsync(buf,buf.Capacity(),InputStreamOptions::None));
        return Windows::Security::Cryptography::CryptographicBuffer::EncodeToBase64String(bytes);
    }
    void update(unsigned change){
        if(!mgr||(change&roster))connect();
        bool reload=change&(roster|metadata);
        auto session=reload?choose():shown;
        if(!session){

            if(!stopped){JsonObject o;str(o,L"status",L"Stopped");send(o,L"media");}
            stopped=true;shown=nullptr;playing=hasArt=false;sent=-1;return;
        }
        auto playback=session.GetPlaybackInfo();if(!playback)throw hresult_error(E_FAIL);
        auto status=playback.PlaybackStatus();
        bool active=status==Status::Playing;
        auto t=session.GetTimelineProperties();
        double pos=0,dur=0;
        if(t){
            pos=t.Position().count()/1e7;dur=t.EndTime().count()/1e7;
            double age=(winrt::clock::now()-t.LastUpdatedTime()).count()/1e7;
            if(active&&age>0&&age<30)pos+=age;
            if(dur>0)pos=std::min(pos,dur);
        }
        bool changed=!shown||shown!=session||status!=lastStatus;
        bool refreshArt=false;hstring art;
        if(reload||changed){
            auto p=waitFor(session.TryGetMediaPropertiesAsync());
            if(!p)throw hresult_error(E_FAIL);
            auto source=session.SourceAppUserModelId();
            refreshArt=!shown||source!=app||title!=p.Title()||artist!=p.Artist()||album!=p.AlbumTitle();
            app=source;title=p.Title();artist=p.Artist();album=p.AlbumTitle();
            if(refreshArt)hasArt=false;
            if(!hasArt&&p.Thumbnail())try{art=cover(p.Thumbnail());hasArt=true;refreshArt=true;}catch(...){}
        }
        auto now=Clock::now();
        double predicted=sent+(playing?std::chrono::duration<double>(now-then).count():0);
        if(dur>0)predicted=std::min(predicted,dur);
        shown=session;stopped=false;lastStatus=status;
        if(!changed&&!refreshArt&&duration==dur&&std::abs(pos-predicted)<(active?0.85:0.05))return;
        JsonObject o;
        str(o,L"status",active?L"Playing":status==Status::Paused?L"Paused":status==Status::Stopped?L"Stopped":status==Status::Changing?L"Changing":status==Status::Opened?L"Opened":L"Closed");
        str(o,L"title",title);str(o,L"artist",artist);str(o,L"album",album);str(o,L"sourceAppId",app);
        num(o,L"position",pos);num(o,L"duration",dur);
        if(refreshArt)str(o,L"cover",art);
        send(o,L"media");sent=pos;duration=dur;then=now;playing=active;
    }
    void command(std::string const& c){
        if(!shown)return;
        if(c=="playPause")waitFor(shown.TryTogglePlayPauseAsync());
        if(c=="next")waitFor(shown.TrySkipNextAsync());
        if(c=="previous")waitFor(shown.TrySkipPreviousAsync());
        if(c.starts_with("seek ")){
            double v=std::stod(c.substr(5));
            if(std::isfinite(v)&&v>=0&&v<1e9)waitFor(shown.TryChangePlaybackPositionAsync(std::llround(v*1e7)));
        }
        box().signal(metadata);
    }
};
int main(int argc,char** argv){
    init_apartment(apartment_type::multi_threaded);
    Audio audio;Notifications notes;Player player;
    notes.toggle(argc==2&&std::string(argv[1])=="--notifications");
    std::thread(stdinLoop).detach();
    send(JsonObject{},L"ready");
    Clock::time_point audioDue{},mediaDue{};
    for(;;){
        unsigned work=box().dirty.exchange(0);
        if(work&input){
            std::deque<std::string> jobs;
            {std::lock_guard guard(box().lock);jobs.swap(box().commands);}
            for(auto& c:jobs)try{
                if(c=="exit")return 0;
                if(c=="notifications 1"||c=="notifications 0")notes.toggle(c.back()=='1');
                else if(c.starts_with("setVolume ")&&audio.control){
                    float v=std::stof(c.substr(10));
                    if(std::isfinite(v))audio.control->SetMasterVolumeLevelScalar(std::clamp(v,0.f,1.f),nullptr);
                }else if(c.starts_with("setMute ")&&audio.control)audio.control->SetMute(c=="setMute 1"||c=="setMute true",nullptr);
                else if(c=="refresh")work|=endpoint|roster|toast;
                else player.command(c);
            }catch(...){}
        }
        if(Clock::now()>=audioDue||(work&(volume|endpoint)))try{
            if(!audio.control||(work&endpoint))audio.bind();
            audio.read();audioDue=Clock::now()+(audio.subscribed?30s:400ms);
        }catch(...){audio.detach();audioDue=Clock::now()+5s;state(L"volume",L"unavailable");}
        if(notes.enabled&&(Clock::now()>=notes.due||(work&toast)))try{notes.refresh();}
        catch(...){notes.toggle(false);notes.toggle(true);notes.due=Clock::now()+15s;state(L"notifications",L"unavailable");}
        if(Clock::now()>=mediaDue||(work&(roster|metadata|timeline)))try{
            if(Clock::now()>=mediaDue||!player.mgr)work|=roster;
            player.update(work);
            if(work&roster)mediaDue=Clock::now()+(player.events?(player.playing?12s:30s):1500ms);
        }catch(...){
            player.watches.clear();player.sessions.revoke();player.current.revoke();
            player.mgr=nullptr;player.shown=nullptr;
            mediaDue=Clock::now()+4s;state(L"media",L"unavailable");
        }
        auto until=std::min(audioDue,mediaDue);
        if(notes.enabled)until=std::min(until,notes.due);
        auto ms=std::chrono::duration_cast<std::chrono::milliseconds>(until-Clock::now()).count();
        WaitForSingleObject(box().wake,static_cast<DWORD>(std::max<long long>(1,ms)));
    }
}
