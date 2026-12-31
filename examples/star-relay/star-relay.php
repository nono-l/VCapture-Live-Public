<?php
/*
Plugin Name: 星つなぎ / Star Relay
Description: [star_relay] で遊べるタップゲーム。ログイン中は自己ベストを保存できます。
Version: 1.0.0
*/
defined('ABSPATH') || exit;
add_shortcode('star_relay',static function(){
    $url=plugins_url('game.html',__FILE__);
    if(is_user_logged_in()){
        $url=add_query_arg(['ajax'=>admin_url('admin-ajax.php'),'token'=>wp_create_nonce('vcl_star_relay')],$url);
    }
    return '<iframe src="'.esc_url($url).'" title="星つなぎ" style="border:0;width:100%;max-width:520px;height:80vh;display:block;margin:auto"></iframe>';
});
function vcl_star_relay_data(){
    check_ajax_referer('vcl_star_relay','token');
    $uid=get_current_user_id();
    if(!$uid || ($_POST['key']??'')!=='best')wp_send_json_error(null,403);
    $best=(int)get_user_meta($uid,'vcl_star_best',true);
    if(($_POST['action']??'')==='star_save'){
        $n=filter_var($_POST['value']??'',FILTER_VALIDATE_INT);
        if(!$n || $n<1 || $n>86400000)wp_send_json_error(null,400);
        if(!$best || $n<$best)update_user_meta($uid,'vcl_star_best',$n);
        wp_send_json_success(true);
    }
    wp_send_json_success($best);
}
add_action('wp_ajax_star_save','vcl_star_relay_data');
add_action('wp_ajax_star_load','vcl_star_relay_data');
